import type { TkbApi } from '../shared/api';

declare global {
  interface Window {
    tkb: TkbApi;
  }
}
export {};
