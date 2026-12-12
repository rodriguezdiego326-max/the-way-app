// Share completion/cancellation are simulated. This is not a UIKit gesture test.
import { Native, Directory, audit, checkpoint, requireThat } from './control';
export const Share = {
  share: async (options: { files?: string[] }) => {
    requireThat(options.files?.length === 1 && options.files[0].startsWith('file://'));
    if (audit.mode === 'active_sweep') await audit.sweep();
    await checkpoint(audit.mode + '_source', { fileName: audit.lastPath });
    if (audit.mode === 'completion') {
      await Native.copy({ from: options.files[0], to: 'cache-audit/saved-copy.json', toDirectory: Directory.Documents });
    }
    if (audit.mode === 'cancel') throw new Error('Share canceled');
    if (audit.mode === 'share_error') throw new Error('injected_share_failure');
    if (audit.mode === 'abort_share') audit.controller.abort();
    return { activityType: 'simulated_callback_native_filesystem_audit' };
  },
};
