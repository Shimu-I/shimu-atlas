import { useState, type FormEvent } from "react";
import { BrandIcon } from "../lib/nav";
import { api, ApiError } from "../lib/api";
import { Button } from "../components/ui/Button";
import { Input } from "../components/ui/Input";

export function AuthPage({ setup, needsKey = false, onDone }: { setup: boolean; needsKey?: boolean; onDone: () => void }) {
  const [username, setUsername] = useState("owner");
  const [show, setShow] = useState(false);
  const [password, setPassword] = useState("");
  const [setupKey, setSetupKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      await api(setup ? "/api/auth/setup" : "/api/auth/login", { method: "POST", json: setup ? { username, password, setup_key: setupKey || undefined } : { username, password } });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError
        ? (err.status === 422 ? "Password needs at least 10 characters." : err.message)
        : "Could not reach the server. Is the backend running?");
    } finally { setBusy(false); }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <form onSubmit={submit} className="w-full max-w-sm glass p-6">
        <BrandIcon aria-hidden className="mb-3 text-accent-text" size={26} />
        <h1 className="font-display text-3xl text-heading">Shimu Atlas</h1>
        <p className="mb-5 mt-1 text-sm text-muted">
          {setup ? "Create your owner account. This is the only account and can be made once." : "Sign in to your library."}
        </p>
        <div className="flex flex-col gap-4">
          {setup
            ? <input type="text" name="username" autoComplete="username" value={username} readOnly hidden aria-hidden tabIndex={-1} />
            : <Input label="Username" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required />}
          <Input label="Password" type={show ? "text" : "password"} autoComplete={setup ? "new-password" : "current-password"}
            hint={setup ? "At least 10 characters." : undefined}
            value={password} onChange={(e) => setPassword(e.target.value)} required />
          <label className="flex items-center gap-2 text-sm text-muted">
            <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show password
          </label>
          {setup && needsKey && <Input label="Setup key" type="password" autoComplete="off"
            hint="The key from your server settings (ATLAS_SETUP_TOKEN). It stops strangers creating the account."
            value={setupKey} onChange={(e) => setSetupKey(e.target.value)} required />}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <Button type="submit" variant="primary" disabled={busy}>{busy ? "Please wait…" : setup ? "Create account" : "Sign in"}</Button>
        </div>
      </form>
    </main>
  );
}
