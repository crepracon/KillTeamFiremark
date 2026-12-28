import { initializeApp } from "firebase/app";
import { getDatabase } from "firebase/database";

const firebaseConfig = {
  apiKey: "AIzaSyDOpxQXs-ytZhyMQOvrjXe-FG6moNgvB1M",
  authDomain: "killteam-app-373b9.firebaseapp.com",
  databaseURL: "https://killteam-app-373b9-default-rtdb.firebaseio.com",
  projectId: "killteam-app-373b9",
  storageBucket: "killteam-app-373b9.firebasestorage.app",
  messagingSenderId: "159981994667",
  appId: "1:159981994667:web:1ffcb645f34abb44ebadee",
};

const firebaseApp = initializeApp(firebaseConfig);
export const db = getDatabase(firebaseApp);

export function getPlayerId() {
  let id = localStorage.getItem("kt:playerId");
  if (!id) {
    id =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem("kt:playerId", id);
  }
  return id;
}

// Turn a Firebase failure into something a player can act on.
export function describeOnlineError(e) {
  const msg = String((e && (e.code || e.message)) || e || "");
  if (/permission/i.test(msg)) {
    return "The online database refused access (permission denied). Its access rules need updating in the Firebase console.";
  }
  if (/timed out|network|offline|disconnect/i.test(msg)) {
    return "Couldn't reach the online database — check your internet connection and try again.";
  }
  return `Online game error: ${msg || "unknown problem"}`;
}

// Firebase queues writes while offline instead of failing, so give up
// after a while rather than leaving a button stuck on "Creating…".
export function withTimeout(promise, ms = 15000) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error("timed out")), ms)),
  ]);
}

export function isOnlineError(e) {
  const msg = String((e && (e.code || e.message)) || "");
  return /permission[_ ]denied|firebase/i.test(msg);
}

export function generateGameCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function isSequentialNumericObject(obj) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
  const keys = Object.keys(obj);
  if (keys.length === 0) return false;
  return (
    keys.every((k) => /^\d+$/.test(k)) &&
    keys
      .map(Number)
      .sort((a, b) => a - b)
      .every((n, i) => n === i)
  );
}

export function deepNormalize(val) {
  if (val === null || val === undefined) return val;
  if (typeof val !== "object") return val;
  if (Array.isArray(val)) return val.map(deepNormalize);
  if (isSequentialNumericObject(val)) {
    return Object.keys(val)
      .sort((a, b) => Number(a) - Number(b))
      .map((k) => deepNormalize(val[k]));
  }
  const result = {};
  for (const k of Object.keys(val)) result[k] = deepNormalize(val[k]);
  return result;
}

function normalizeSide(side) {
  if (!side) return side;
  const ops = (side.ops ? deepNormalize(side.ops) : []).map((op) => ({
    ...op,
    weapons: op.weapons ? deepNormalize(op.weapons) : [],
    abilities: op.abilities ? deepNormalize(op.abilities) : [],
    // Firebase drops empty arrays and the app may write effects as objects.
    ...(op.expiredEffects ? { expiredEffects: Object.values(op.expiredEffects).filter(Boolean) } : {}),
    aplEffects: Array.isArray(op.aplEffects) ? op.aplEffects.filter(Boolean)
      : op.aplEffects && typeof op.aplEffects === "object" ? Object.values(op.aplEffects).filter(Boolean)
      : [],
    apSpent: Number.isFinite(op.apSpent) ? op.apSpent : 0,
  }));
  return {
    ...side,
    ops,
    ploys: side.ploys ? deepNormalize(side.ploys) : [],
    equipment: side.equipment ? deepNormalize(side.equipment) : [],
    tacOps: side.tacOps ? deepNormalize(side.tacOps) : [],
    scoredTacOps: side.scoredTacOps ? deepNormalize(side.scoredTacOps) : [],
    activePloys: side.activePloys ? deepNormalize(side.activePloys) : [],
    usedPloys: side.usedPloys ? deepNormalize(side.usedPloys) : [],
    capturePoints: side.capturePoints
      ? deepNormalize(side.capturePoints)
      : [false, false, false],
  };
}

export function normalizeGame(raw) {
  if (!raw) return null;
  const rawSides = raw.sides ? deepNormalize(raw.sides) : [];
  const sides = (Array.isArray(rawSides) ? rawSides : []).map(normalizeSide);
  const log = raw.log
    ? Object.values(raw.log).sort((a, b) => (b.ts || 0) - (a.ts || 0))
    : [];
  // Snapshot kept so Back can undo a mis-tapped "next turning point".
  let undoAdvance = null;
  if (raw.undoAdvance && raw.undoAdvance.sides) {
    const undoSides = deepNormalize(raw.undoAdvance.sides);
    if (Array.isArray(undoSides)) {
      undoAdvance = { tp: raw.undoAdvance.tp, sides: undoSides.map(normalizeSide) };
      if (raw.undoAdvance.turnOrder) undoAdvance.turnOrder = Object.values(raw.undoAdvance.turnOrder);
    }
  }
  const turnOrder = raw.turnOrder ? Object.values(raw.turnOrder) : [];
  return { ...raw, sides, log, undoAdvance, turnOrder };
}
