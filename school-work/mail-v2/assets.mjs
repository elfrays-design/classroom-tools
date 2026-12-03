export const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
export const assetRoot = new URL('./assets/', import.meta.url).href;
