'use strict';
importScripts('pixel-normal.js?v=4', 'perfect-pixel.js?v=4', 'operations.js?v=4', 'material.js?v=4');
self.onmessage = ({ data: { id, args, material } }) => {
  try {
    const frame = (material ? Flow.shade : Flow.process)(...args);
    self.postMessage({ id, frame }, [frame.data.buffer]);
  } catch (error) {
    self.postMessage({ id, error: error.message });
  }
};
