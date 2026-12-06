import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const builder = require('electron-builder');
const { UninstallerReader } = require('app-builder-lib/out/targets/nsis/nsisUtil');
const { WineVmManager } = require('app-builder-lib/out/vm/WineVm');

if (process.platform === 'linux') {
  const origExec = WineVmManager.prototype.exec;
  WineVmManager.prototype.exec = async function patchedWineExec(file, args, options, isLogOutIfDebug) {
    try {
      return await origExec.call(this, file, args, options, isLogOutIfDebug);
    } catch (err) {
      const targetExe = String(file || '');
      if (targetExe.toLowerCase().endsWith('.exe')) {
        const uninstallerPath = path.join(
          path.dirname(targetExe),
          `${path.basename(targetExe, 'exe')}__uninstaller.exe`
        );
        console.log(`[build-win-installers] Wine unavailable; extracting NSIS uninstaller via pure Node UninstallerReader -> ${uninstallerPath}`);
        await UninstallerReader.exec(targetExe, uninstallerPath);
        return '';
      }
      throw err;
    }
  };
}

await builder.build({
  targets: builder.Platform.WINDOWS.createTarget(['nsis', 'portable'], builder.Arch.x64),
  config: path.resolve('electron-builder.yml'),
});
