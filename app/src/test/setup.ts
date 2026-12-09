import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';

// What jsdom 31 lacks.
if (!window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }),
  });
}

if (!('ResizeObserver' in window)) {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.defineProperty(window, 'ResizeObserver', { writable: true, configurable: true, value: ResizeObserverStub });
  Object.defineProperty(globalThis, 'ResizeObserver', { writable: true, configurable: true, value: ResizeObserverStub });
}

const proto = Element.prototype as unknown as Record<string, unknown>;
if (!proto.scrollIntoView) proto.scrollIntoView = function scrollIntoView() {};
if (!proto.setPointerCapture) proto.setPointerCapture = function setPointerCapture() {};
if (!proto.releasePointerCapture) proto.releasePointerCapture = function releasePointerCapture() {};
if (!proto.hasPointerCapture) proto.hasPointerCapture = function hasPointerCapture() {
  return false;
};

afterEach(() => {
  cleanup();
  window.location.hash = '';
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
});
