/** The converter's page: open a model, pick how it should look, save the sheet. */
import {
  AmbientLight,
  Color,
  DirectionalLight,
  GridHelper,
  OrthographicCamera,
  Scene,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { el } from '../core/dom';
import { COLOR_PRESETS, PAINT_SLOTS, type PaintSlot } from '../core/paint';
import { DIRECTION_COUNTS, FORWARDS, VIEWS, VIEW_IDS, cameraAt, yawFor } from '../core/view';
import { LIBRARY } from '../library/library';
import { loadFromLibrary } from './api';
import type { Converter, Inspection } from './converter';
import type { Source } from './load';
import { filesOf, makeSheet, repaint, type Sheet } from './make';
import { DEFAULTS, command, complete, viewSettings, type Settings } from './settings';
import { corner } from './sheet';

const FPS = [6, 8, 10, 12, 15, 24, 30];
const FACES = {
  '+z': 'Toward +Z (usual)',
  '-z': 'Toward −Z',
  '+x': 'Toward +X',
  '-x': 'Toward −X',
};
const SLOT_NAMES: Record<PaintSlot, string> = {
  primary: 'Color 1',
  secondary: 'Color 2',
  tertiary: 'Color 3',
};

export class App {
  private settings: Settings = { ...DEFAULTS, colors: { ...DEFAULTS.colors } };
  private found: Inspection | null = null;
  /** For the command to copy. */
  private from = '';
  private animationFiles: string[] = [];
  private time = 0;
  private playing = true;
  private lastTick = 0;
  private sheet: Sheet | null = null;
  private madeKey = '';
  private shownDirection = 0;
  private busy = false;
  private stopAsked = false;
  private readonly refreshers: (() => void)[] = [];

  private readonly gl = new WebGLRenderer({ antialias: true });
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, -1000, 1000);
  private readonly orbit = new OrbitControls(this.camera, this.gl.domElement);
  private readonly grid = new GridHelper(10, 20, 0x59636e, 0x3a424b);

  private readonly stage = el('div', 'stage');
  private readonly welcome = el('div', 'welcome');
  private readonly spinner = el('div', 'spinner');
  private readonly result = el('div', 'result');
  private readonly player = el('canvas', 'checker');
  private readonly sheetBox = el('div', 'sheetbox checker fit');
  private readonly turns = el('select');
  private readonly controls = el('fieldset');
  private readonly error = el('p', 'error');
  private readonly facts = el('p', 'note');
  private readonly clipPicker = el('select');
  private readonly materials = el('div', 'materials');
  private readonly generateButton = el('button', 'main wide');
  private readonly saveButton = el('button', '', 'Save sheet');
  private readonly note = el('p', 'note');
  private readonly scrubber = el('input');

  constructor(
    private readonly root: HTMLElement,
    private readonly converter: Converter,
  ) {
    root.id = 'converter';
    const left = el('div', 'left');
    const panel = el('div', 'panel');
    left.append(this.stage, this.result);
    root.append(left, panel);
    this.buildStage();
    this.buildPanel(panel);
    this.spinner.hidden = this.error.hidden = this.result.hidden = true;
    this.controls.disabled = true;
    root.addEventListener('dragover', (e) => {
      e.preventDefault();
      root.classList.add('dragging');
    });
    root.addEventListener('dragleave', (e) => {
      if (!e.relatedTarget) root.classList.remove('dragging');
    });
    root.addEventListener('drop', (e) => {
      e.preventDefault();
      root.classList.remove('dragging');
      void this.openLocal([...(e.dataTransfer?.files ?? [])]);
    });
    this.refresh();
    requestAnimationFrame((now) => this.tick(now));
  }

  // --- Opening things ---

  async openLibrary(id: string, change: Partial<Settings> = {}): Promise<void> {
    await this.open(`library:${id}`, () => loadFromLibrary(this.converter, id), change);
  }

  /** Files from this computer. With a model open, files that only have animations are added to it. */
  private async openLocal(files: readonly File[], add = false): Promise<void> {
    if (!files.length) return;
    const sources: Source[] = files.map((f) => ({ name: f.name, url: URL.createObjectURL(f) }));
    const names = files.map((f) => f.name).filter((n) => /\.(glb|gltf|fbx)$/i.test(n));
    if (add) {
      await this.guard(async () => {
        const before = new Set(this.found!.clips.map((c) => c.name));
        this.found = await this.converter.addAnimations(sources);
        this.animationFiles.push(...names);
        this.settings.clip =
          this.found.clips.find((c) => !before.has(c.name))?.name ?? this.settings.clip;
        this.time = 0;
      });
    } else await this.open(names[0] ?? files[0]!.name, () => this.converter.load(sources));
    for (const s of sources) URL.revokeObjectURL(s.url);
  }

  private async open(
    from: string,
    load: () => Promise<Inspection>,
    change: Partial<Settings> = {},
  ): Promise<void> {
    await this.guard(async () => {
      this.found = await load();
      this.from = from;
      this.animationFiles = [];
      this.settings = { ...this.settings, clip: null, height: null, paint: {}, forward: '+z' };
      const { clips } = this.found;
      const start =
        clips.find((c) => /walk/i.test(c.name)) ?? clips.find((c) => c.loop) ?? clips[0];
      this.settings.clip = start?.name ?? null;
      const tall = this.found.size[1];
      // Files in centimetres and the like: start with something that can be seen.
      if (tall > 30 || Math.max(...this.found.size) < 0.05) this.settings.height = 1.8;
      Object.assign(this.settings, change);
      this.time = 0;
      this.sheet = null;
      this.madeKey = '';
    });
    this.orbitView();
  }

  /** Do something that can go wrong, and say so if it does. */
  private async guard(job: () => Promise<void>): Promise<void> {
    this.error.hidden = true;
    this.spinner.hidden = false;
    try {
      await job();
    } catch (error) {
      this.fail(error);
    } finally {
      this.spinner.hidden = true;
      this.refresh();
    }
  }

  private fail(error: unknown): void {
    this.error.textContent = error instanceof Error ? error.message : String(error);
    this.error.hidden = false;
    this.error.scrollIntoView({ block: 'nearest' });
  }

  // --- The page ---

  private buildStage(): void {
    this.stage.append(this.gl.domElement);
    this.scene.background = new Color(0x2a3036);
    const sun = new DirectionalLight(0xffffff, 2.2);
    sun.position.set(1, 3, 2);
    this.scene.add(sun, new AmbientLight(0xffffff, 0.9), this.grid, this.converter.root);
    this.gl.setPixelRatio(Math.min(devicePixelRatio, 2));
    new ResizeObserver(() => this.resize()).observe(this.stage);

    const tools = el('div', 'tools');
    tools.append(
      this.button('Look around', () => this.orbitView()),
      this.button("Sprite's view", () => this.spriteView()),
    );
    this.stage.append(tools);

    this.welcome.append(
      el('h2', '', 'Turn a 3D model into a sprite sheet'),
      el(
        'p',
        '',
        'Drop a .glb, .gltf or .fbx file here, or start with a built-in model. Your files stay on this device.',
      ),
    );
    const row = el('div', 'row');
    const demo = this.button('Try the mannequin', () => void this.openLibrary('mannequin'));
    row.append(this.filePicker('Open a model…', false, 'main'), demo);
    this.welcome.append(row);
    this.stage.append(this.welcome, this.spinner);

    const play = el('div', 'play');
    this.turns.setAttribute('aria-label', 'Direction shown');
    this.turns.onchange = () => (this.shownDirection = Number(this.turns.value));
    play.append(this.player, this.turns);
    this.sheetBox.title = 'Click to see it at full size';
    this.sheetBox.onclick = () => this.sheetBox.classList.toggle('fit');
    this.result.append(play, this.sheetBox);
  }

  private buildPanel(panel: HTMLElement): void {
    const header = el('header');
    header.append(el('h1', '', '3D to 2D'));
    for (const [label, href] of [
      ['How to use it', 'help.html'],
      ['Soldier kit', 'soldier.html'],
      ['GitHub', 'https://github.com/NoahWright87/3d-to-2d'],
    ] as const) {
      const a = el('a', '', label);
      a.href = href;
      header.append(a);
    }
    panel.append(header);

    const library = el('select');
    library.append(option('', 'Built-in models…'));
    for (const group of new Set(Object.values(LIBRARY).map((m) => m.group))) {
      const box = el('optgroup');
      box.label = group;
      for (const [id, m] of Object.entries(LIBRARY))
        if (m.group === group) box.append(option(id, m.label));
      library.append(box);
    }
    library.setAttribute('aria-label', 'Built-in models');
    library.onchange = () => {
      if (library.value) void this.openLibrary(library.value);
    };
    this.refreshers.push(() => {
      library.value = this.from.startsWith('library:') ? this.from.slice(8) : '';
    });
    const open = el('div', 'row');
    open.append(this.filePicker('Open a model…', false));
    panel.append(el('h2', '', '1. Model'), open, library, this.facts, this.error, this.controls);
    library.style.marginTop = '8px';

    this.buildAnimation();
    this.buildView();
    this.buildSize();
    this.buildLook();

    this.generateButton.onclick = () => {
      if (this.busy) this.stopAsked = true;
      else void this.generate();
    };
    this.saveButton.onclick = () => this.save();
    const copy = this.button('Copy command', () => void this.copyCommand(copy));
    copy.title =
      'The command that makes this same sheet from a terminal, a build script or an AI agent';
    const save = el('div', 'row');
    save.style.marginTop = '8px';
    save.append(this.saveButton, copy);
    this.refreshers.push(() => (copy.disabled = !this.found));
    panel.append(this.generateButton, this.note, save);
  }

  private section(title: string, ...content: HTMLElement[]): void {
    this.controls.append(el('h2', '', title), ...content);
  }

  private buildAnimation(): void {
    this.clipPicker.setAttribute('aria-label', 'Animation');
    this.clipPicker.onchange = () => {
      this.time = 0;
      this.playing = true;
      this.change({ clip: this.clipPicker.value || null });
    };
    const add = this.filePicker('Add animations…', true);
    add.title = 'From other files, made for the same skeleton';
    const row = el('div', 'row');
    const play = this.button('', () => {
      this.playing = !this.playing;
      this.refresh();
    });
    this.scrubber.type = 'range';
    this.scrubber.max = '1';
    this.scrubber.step = 'any';
    this.scrubber.style.flex = '1';
    this.scrubber.setAttribute('aria-label', 'Moment in the animation');
    this.scrubber.oninput = () => {
      this.playing = false;
      this.time = Number(this.scrubber.value) * this.converter.seconds(this.settings);
      this.refresh();
    };
    row.append(play, this.scrubber);
    const more = el('div');
    more.append(
      row,
      this.grid2(
        this.pick(
          'Frames per second',
          FPS,
          (s) => s.fps,
          (fps) => this.change({ fps }),
        ),
        this.pick(
          'Repeats',
          ['auto', 'yes', 'no'],
          (s) => (s.loop === null ? 'auto' : s.loop ? 'yes' : 'no'),
          (v) => this.change({ loop: v === 'auto' ? null : v === 'yes' }),
        ),
      ),
      this.check(
        'Stay on the spot',
        (s) => s.inPlace,
        (inPlace) => this.change({ inPlace }),
      ),
    );
    this.refreshers.push(() => {
      more.hidden = !this.settings.clip;
      play.textContent = this.playing ? '❚❚ Pause' : '▶ Play';
    });
    const adding = el('div', 'row');
    adding.style.marginTop = '8px';
    adding.append(add);
    this.section('2. Animation', this.clipPicker, adding, more);
  }

  private buildView(): void {
    const views = el('div', 'row');
    for (const id of VIEW_IDS)
      views.append(
        this.button(
          VIEWS[id].label,
          () => {
            this.change(viewSettings(id));
            this.spriteView();
          },
          () => this.settings.pitch === VIEWS[id].pitch,
        ),
      );
    const pitch = el('input');
    pitch.type = 'range';
    pitch.max = '90';
    pitch.oninput = () => {
      this.change({ pitch: Number(pitch.value) });
      this.spriteView();
    };
    const label = el('label', 'field');
    const text = el('span');
    label.append(text, pitch);
    label.style.marginTop = '8px';
    this.refreshers.push(() => {
      pitch.value = String(this.settings.pitch);
      text.textContent = `Camera angle: ${this.settings.pitch}° (90° is straight down)`;
    });
    this.section(
      '3. View',
      views,
      label,
      this.grid2(
        this.pick(
          'Directions',
          [...DIRECTION_COUNTS],
          (s) => s.directions,
          (directions) => this.change({ directions }),
        ),
        this.pick(
          'First one',
          [0, 45, 90, 135, 180, 225, 270, 315],
          (s) => s.startAngle,
          (startAngle) => this.change({ startAngle }),
          (v) =>
            `${v}° ${['right', 'down-right', 'down', 'down-left', 'left', 'up-left', 'up', 'up-right'][v / 45]}`,
        ),
        this.pick(
          'Front of the model',
          [...FORWARDS],
          (s) => s.forward,
          (forward) => this.change({ forward }),
          (v) => FACES[v],
        ),
      ),
    );
  }

  private buildSize(): void {
    this.section(
      '4. Size',
      this.grid2(
        this.number(
          'Pixels per metre',
          1,
          (s) => s.pxPerMeter,
          (v) => this.change({ pxPerMeter: v ?? DEFAULTS.pxPerMeter }),
        ),
        this.number(
          'Height in metres',
          0.01,
          (s) => s.height,
          (height) => this.change({ height }),
          'as in the file',
        ),
        this.number(
          'Frame size in px',
          1,
          (s) => s.frame,
          (frame) => this.change({ frame }),
          'automatic',
        ),
        this.number(
          'Frames per row',
          1,
          (s) => s.columns,
          (columns) => this.change({ columns }),
          'automatic',
        ),
      ),
    );
  }

  private buildLook(): void {
    const colors = el('div', 'grid');
    colors.style.gridTemplateColumns = 'repeat(3, 1fr)';
    for (const slot of PAINT_SLOTS) {
      const input = el('input');
      input.type = 'color';
      input.oninput = () => {
        const colors = { ...this.settings.colors, [slot]: parseInt(input.value.slice(1), 16) };
        this.change({ colors });
        if (this.sheet) repaint(this.sheet, colors);
      };
      const label = el('label', 'field', SLOT_NAMES[slot]);
      label.append(input);
      colors.append(label);
      this.refreshers.push(() => (input.value = hex(this.settings.colors[slot])));
    }
    const presets = el('div', 'row');
    presets.style.marginTop = '8px';
    for (const [name, preset] of Object.entries(COLOR_PRESETS))
      presets.append(
        this.button(name[0]!.toUpperCase() + name.slice(1), () => {
          this.change({ colors: { ...preset } });
          if (this.sheet) repaint(this.sheet, preset);
        }),
      );
    const paint = el('div');
    paint.append(colors, presets);
    this.refreshers.push(() => (paint.hidden = !Object.keys(this.settings.paint).length));
    const about = el(
      'p',
      'note',
      'Give parts a color slot to get a mask as well, so your game can repaint them (teams, skins).',
    );
    const number = (label: string, key: 'outline' | 'crease'): HTMLElement =>
      this.number(
        label,
        0.25,
        (s) => s[key],
        (v) => this.change({ [key]: v ?? DEFAULTS[key] }),
      );
    this.section(
      '5. Look',
      this.grid2(
        number('Outline in px', 'outline'),
        number('Inner lines in px', 'crease'),
        this.pick(
          'Light',
          ['camera', 'sun'],
          (s) => s.light,
          (light) => this.change({ light }),
          (v) => ({ camera: 'From the camera', sun: 'From the top left' })[v],
        ),
      ),
    );
    this.section('6. Colors to change in the game', about, this.materials, paint);
  }

  // --- Small parts ---

  private button(label: string, act: () => void, pressed?: () => boolean): HTMLButtonElement {
    const b = el('button', '', label);
    b.type = 'button';
    b.onclick = act;
    if (pressed) this.refreshers.push(() => b.setAttribute('aria-pressed', String(pressed())));
    return b;
  }

  private filePicker(label: string, add: boolean, className = ''): HTMLButtonElement {
    const input = el('input');
    input.type = 'file';
    input.multiple = true;
    input.hidden = true;
    input.onchange = () => {
      const files = [...(input.files ?? [])];
      input.value = '';
      void this.openLocal(files, add);
    };
    const b = this.button(label, () => input.click());
    b.className = className;
    b.append(input);
    input.onclick = (e) => e.stopPropagation();
    return b;
  }

  private grid2(...content: HTMLElement[]): HTMLElement {
    const box = el('div', 'grid');
    box.append(...content);
    return box;
  }

  private pick<T extends string | number>(
    label: string,
    values: readonly T[],
    get: (s: Settings) => T,
    set: (value: T) => void,
    name: (value: T) => string = String,
  ): HTMLElement {
    const select = el('select');
    select.append(...values.map((v) => option(String(v), name(v))));
    select.onchange = () => set(values.find((v) => String(v) === select.value)!);
    this.refreshers.push(() => (select.value = String(get(this.settings))));
    const box = el('label', 'field', label);
    box.append(select);
    return box;
  }

  private number(
    label: string,
    step: number,
    get: (s: Settings) => number | null,
    set: (value: number | null) => void,
    empty = '',
  ): HTMLElement {
    const input = el('input');
    input.type = 'number';
    input.min = '0';
    input.step = String(step);
    input.placeholder = empty;
    input.onchange = () => set(input.value === '' ? null : Number(input.value));
    this.refreshers.push(() => {
      if (document.activeElement !== input) input.value = String(get(this.settings) ?? '');
    });
    const box = el('label', 'field', label);
    box.append(input);
    return box;
  }

  private check(
    label: string,
    get: (s: Settings) => boolean,
    set: (on: boolean) => void,
  ): HTMLElement {
    const input = el('input');
    input.type = 'checkbox';
    input.onchange = () => set(input.checked);
    this.refreshers.push(() => (input.checked = get(this.settings)));
    const box = el('label', 'check');
    box.append(input, label);
    return box;
  }

  // --- When something changes ---

  private change(change: Partial<Settings>): void {
    const next = { ...this.settings, ...change };
    try {
      complete(next);
      this.error.hidden = true;
      this.settings = next;
    } catch (error) {
      this.fail(error);
    }
    this.refresh();
  }

  private key(): string {
    const { colors: _, ...rest } = this.settings;
    return JSON.stringify([this.from, this.animationFiles, rest]);
  }

  private refresh(): void {
    const { found, settings } = this;
    this.welcome.hidden = found !== null;
    this.controls.disabled = !found || this.busy;
    if (found) {
      this.listChoices(found);
      const [w, h, d] = found.size.map((v) => v.toFixed(2));
      this.facts.textContent = [
        `${found.name}: ${w} × ${h} × ${d} m, ${found.triangles.toLocaleString('en')} triangles, ${found.clips.length} animations.`,
        ...found.warnings,
      ].join(' ');
      if (!this.busy)
        try {
          this.converter.setUp(settings);
          this.show();
        } catch (error) {
          this.fail(error);
        }
    }
    for (const f of this.refreshers) f();
    const current = this.sheet !== null && this.madeKey === this.key();
    this.result.hidden = !this.sheet;
    this.result.classList.toggle('stale', !current);
    this.generateButton.disabled = !found || (this.busy ? this.stopAsked : current);
    if (!this.busy) this.generateButton.textContent = 'Generate sprite sheet';
    this.saveButton.disabled = !current || this.busy;
    this.note.textContent = !this.sheet
      ? ''
      : current
        ? describe(this.sheet)
        : 'This sheet is from before your last change.';
  }

  private listChoices(found: Inspection): void {
    const wanted = JSON.stringify([found.name, found.clips, found.materials]);
    if (this.materials.dataset.for !== wanted) {
      this.materials.dataset.for = wanted;
      this.clipPicker.replaceChildren(
        option('', 'None (still)'),
        ...found.clips.map((c) =>
          option(c.name, `${c.name.replaceAll('_', ' ')} (${c.seconds.toFixed(1)} s)`),
        ),
      );
      this.materials.replaceChildren(
        ...found.materials.flatMap((name) => {
          const select = el('select');
          select.setAttribute('aria-label', `Color of ${name}`);
          select.append(option('', 'Its own'), ...PAINT_SLOTS.map((p) => option(p, SLOT_NAMES[p])));
          select.dataset.material = name;
          select.onchange = () => {
            const paint = { ...this.settings.paint };
            if (select.value) paint[name] = select.value as PaintSlot;
            else delete paint[name];
            this.change({ paint });
          };
          const label = el('span', '', name);
          label.title = name;
          return [label, select];
        }),
      );
    }
    this.clipPicker.value = this.settings.clip ?? '';
    for (const s of this.materials.querySelectorAll('select'))
      s.value = this.settings.paint[s.dataset.material!] ?? '';
  }

  // --- The stage ---

  private show(): void {
    const { settings } = this;
    const first = yawFor(settings.startAngle, settings.forward);
    this.converter.strike(this.time, first);
    this.draw();
  }

  private tall(): number {
    const { found, settings } = this;
    if (!found) return 2;
    const [w, h, d] = found.size;
    const scale = settings.height ? settings.height / (h || 1) : 1;
    return Math.max(w, h, d) * scale;
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.stage;
    if (!w || !h) return;
    this.gl.setSize(w, h, false);
    const half = (this.tall() * 1.5 * Math.max(1, h / w)) / 2;
    Object.assign(this.camera, {
      top: half,
      bottom: -half,
      left: (-half * w) / h,
      right: (half * w) / h,
    });
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  private orbitView(): void {
    this.lookFrom(3, 2, 4);
  }

  private spriteView(): void {
    const { x, y, z } = cameraAt(this.settings.pitch).toCamera;
    // Exactly overhead the camera wouldn't know which way is up.
    this.lookFrom(x, y, Math.max(z, 1e-4));
  }

  private lookFrom(x: number, y: number, z: number): void {
    const tall = this.tall();
    this.grid.scale.setScalar(tall / 2);
    const middle = this.found
      ? (this.found.size[1] *
          (this.settings.height ? this.settings.height / (this.found.size[1] || 1) : 1)) /
        2
      : 1;
    const far = (tall * 3) / Math.hypot(x, y, z);
    this.orbit.target.set(0, middle, 0);
    this.camera.position.set(x * far, middle + y * far, z * far);
    this.camera.zoom = 1;
    this.resize();
    this.orbit.update();
    this.draw();
  }

  private draw(): void {
    this.gl.render(this.scene, this.camera);
  }

  /** Move on, unless a sheet is being made: that needs the model to itself. */
  private tick(now: number): void {
    const passed = Math.min((now - this.lastTick) / 1000, 0.1);
    this.lastTick = now;
    if (this.found && !this.busy && this.spinner.hidden) {
      const seconds = this.converter.seconds(this.settings);
      if (seconds && this.playing) {
        this.time = (this.time + passed) % seconds;
        this.scrubber.value = String(this.time / seconds);
        this.show();
      } else this.draw();
    }
    if (this.sheet) {
      const { info, color } = this.sheet;
      const at = corner(
        info,
        this.shownDirection,
        Math.floor((now / 1000) * info.fps) % info.frames,
      );
      const ctx = this.player.getContext('2d')!;
      ctx.clearRect(0, 0, info.frameWidth, info.frameHeight);
      ctx.drawImage(
        color,
        ...at,
        info.frameWidth,
        info.frameHeight,
        0,
        0,
        info.frameWidth,
        info.frameHeight,
      );
    }
    requestAnimationFrame((next) => this.tick(next));
  }

  // --- Making and saving ---

  private async generate(): Promise<void> {
    const key = this.key();
    this.busy = true;
    this.stopAsked = false;
    this.error.hidden = true;
    this.refresh();
    try {
      const sheet = await makeSheet(this.converter, this.settings, (done, of) => {
        this.generateButton.textContent = `${done} of ${of} · click to stop`;
        return !this.stopAsked;
      });
      if (sheet) {
        this.sheet = sheet;
        this.madeKey = key;
        this.shownDirection = 0;
        this.player.width = sheet.info.frameWidth;
        this.player.height = sheet.info.frameHeight;
        this.turns.replaceChildren(
          ...sheet.info.directions.map((d, i) =>
            option(String(i), `Facing ${d.name.toUpperCase()}`),
          ),
        );
        this.turns.hidden = sheet.info.directions.length < 2;
        this.sheetBox.replaceChildren(sheet.color);
      }
    } catch (error) {
      this.fail(error);
    } finally {
      this.busy = false;
      this.refresh();
    }
  }

  private save(): void {
    const { sheet } = this;
    if (!sheet) return;
    for (const [name, canvas] of Object.entries(filesOf(sheet)))
      canvas.toBlob((blob) => blob && download(blob, name), 'image/png');
    const json = JSON.stringify(sheet.info, null, 2);
    download(new Blob([json], { type: 'application/json' }), `${sheet.info.name}.json`);
  }

  private async copyCommand(button: HTMLButtonElement): Promise<void> {
    const text = command(this.settings, this.from, this.animationFiles);
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = 'Copied';
      setTimeout(() => (button.textContent = 'Copy command'), 1500);
    } catch {
      this.note.textContent = text;
    }
  }
}

function describe({ info, color, mask }: Sheet): string {
  const each = `${info.frames} frame${info.frames === 1 ? '' : 's'}`;
  const facing = info.directions.length > 1 ? ` × ${info.directions.length} directions` : '';
  return `${each}${facing}, ${info.frameWidth} × ${info.frameHeight} px each; sheet ${color.width} × ${color.height}. Saves a PNG and a JSON file${mask ? ', plus the grey sheet and its mask' : ''}.`;
}

const hex = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

function option(value: string, label: string): HTMLOptionElement {
  const o = el('option', '', label);
  o.value = value;
  return o;
}

function download(blob: Blob, name: string): void {
  const a = el('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
