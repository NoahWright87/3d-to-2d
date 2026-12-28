/** `index.html`. `?api` leaves the page empty, for scripts; `?model=<library id>` opens a model. */
import './style.css';
import { VIEWS, type ViewId } from '../core/view';
import { apiFor } from './api';
import { App } from './app';
import { Converter } from './converter';
import { complete, viewSettings, type Settings } from './settings';

const params = new URLSearchParams(location.search);
const converter = new Converter();

if (!params.has('api')) {
  const app = new App(document.getElementById('app')!, converter);
  const model = params.get('model');
  const change: Partial<Settings> = {};
  const view = params.get('view');
  if (view && view in VIEWS) Object.assign(change, viewSettings(view as ViewId));
  if (params.has('clip')) change.clip = params.get('clip');
  if (params.has('directions')) change.directions = Number(params.get('directions'));
  try {
    complete(change);
  } catch {
    delete change.directions;
  }
  if (model) void app.openLibrary(model, change);
} else window.convert3d = apiFor(converter);
