// No Firebase SDK, network requests or remote side effects in this preview.
export const initializeApp = () => null;
export const getDatabase = () => null;
export const ref = () => null;
export const onValue = () => () => {};
const offline = () => Promise.reject(new Error("Online play is disabled in Test Mode."));
export { offline as get, offline as set, offline as update, offline as push, offline as runTransaction };
