// Only two explicit fault points are injected; normal operations use iOS Filesystem.
import { Native, Directory, Encoding, audit, checkpoint } from './control';
export { Directory, Encoding };
export const Filesystem = {
  readdir: Native.readdir,
  writeFile: async (options: Parameters<typeof Native.writeFile>[0]) => {
    const result = await Native.writeFile(options);
    audit.lastPath = options.path;
    if (audit.mode === 'partial_write') {
      await checkpoint('partial_write_source', { fileName: options.path });
      throw new Error('injected_write_failure_after_native_write');
    }
    return result;
  },
  stat: async (options: Parameters<typeof Native.stat>[0]) => {
    const result = await Native.stat(options);
    if (audit.mode === 'stat_error') {
      await checkpoint('stat_error_source', { fileName: options.path });
      throw new Error('injected_stat_failure_after_native_stat');
    }
    return result;
  },
  deleteFile: async (options: Parameters<typeof Native.deleteFile>[0]) => {
    if (audit.mode === 'cleanup_failure') throw Object.assign(new Error('injected_unlink_failure'), { code: 'OS-PLUG-FILE-0006' });
    return Native.deleteFile(options);
  },
};
