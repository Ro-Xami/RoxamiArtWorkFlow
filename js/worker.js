'use strict';
importScripts('pixel-normal.js', 'perfect-pixel.js', 'operations.js');
self.onmessage = ({ data: { id, args } }) => {
  try {
    const frame = Flow.process(...args);
    self.postMessage({ id, frame }, [frame.data.buffer]);
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};
