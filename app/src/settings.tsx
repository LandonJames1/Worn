import { signOut } from './api';
import type { Shared } from './closet';
import { message } from './ui';

declare const __VERSION__: string;
const mb = (n: number) => (n < 1024 ** 3 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`);

export function SettingsPage({ closet, say }: Shared) {
  return (
    <>
      <h1><span>Settings</span></h1>
      <div className="pad item">
        <h2>Photo storage</h2>
        <p>{mb(closet.storage.used)} of {mb(closet.storage.limit)} used</p>
        <h2>App</h2>
        <p>Version: {__VERSION__}</p>
        <div className="row spaced"><button onClick={async () => { try { await signOut(); } catch (e) { say({ text: message(e) }); } }}>Sign out</button></div>
      </div>
    </>
  );
}
