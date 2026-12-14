// Keep synthetic queue entries independent of the installed staging app.
const prefix = 'solapath.recorderProbe.' + __SOURCE__ + '.';
export const localStorage = {
  getItem: key => window.localStorage.getItem(prefix + key),
  setItem: (key, value) => window.localStorage.setItem(prefix + key, value),
  removeItem: key => window.localStorage.removeItem(prefix + key)
};
