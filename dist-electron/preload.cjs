var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// electron/preload.ts
var preload_exports = {};
module.exports = __toCommonJS(preload_exports);
var import_electron = require("electron");
var api = {
  isElectron: true,
  getDefaults: () => import_electron.ipcRenderer.invoke("pdd:get-defaults"),
  previewInput: (inputPath) => import_electron.ipcRenderer.invoke("pdd:preview-input", { inputPath }),
  uploadFile: (filename, base64) => import_electron.ipcRenderer.invoke("pdd:upload", { filename, base64 }),
  parseObserverParams: (filename, content) => import_electron.ipcRenderer.invoke("pdd:parse-observer-params", { filename, content }),
  manipulate: (payload) => import_electron.ipcRenderer.invoke("pdd:manipulate", payload),
  runSimulation: (payload) => import_electron.ipcRenderer.invoke("pdd:run", payload),
  saveArtifact: (kind, filename) => import_electron.ipcRenderer.invoke("pdd:save-artifact", { kind, filename }),
  studyAction: (action, payload, actorRole) => import_electron.ipcRenderer.invoke("pdd:study-action", { action, payload, actorRole }),
  studyUploadStimulus: (filename, base64, metadata, actorRole) => import_electron.ipcRenderer.invoke("pdd:study-upload-stimulus", { filename, base64, metadata, actorRole }),
  saveStudyExport: (kind, filename) => import_electron.ipcRenderer.invoke("pdd:save-study-export", { kind, filename }),
  openDataFolder: () => import_electron.ipcRenderer.invoke("pdd:open-data-folder"),
  getAppInfo: () => import_electron.ipcRenderer.invoke("pdd:get-app-info")
};
import_electron.contextBridge.exposeInMainWorld("electronAPI", api);
