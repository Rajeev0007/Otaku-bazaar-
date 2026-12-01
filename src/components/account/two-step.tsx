"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { twoStepAction, type FormState } from "@/app/actions/auth";
import { confirmTwoStepAction, disableTwoStepAction, newRecoveryCodesAction, startTwoStepAction, type TwoStepState } from "@/app/actions/two-step";
import { Button } from "@/components/ui/button";
import { Field, FormError, FormSuccess, Input } from "@/components/ui/field";

const codeInput = { inputMode: "numeric" as const, autoComplete: "one-time-code", maxLength: 12, required: true, autoFocus: true, className: "text-center font-mono text-lg tracking-[0.3em]" };

/** Sign-in step 2. */
export function TwoStepLoginForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(twoStepAction, null);
  const [recovery, setRecovery] = useState(false);
  return (
    <form action={action} className="space-y-4">
      <FormError message={state?.error} />
      <Field label={recovery ? "Recovery code" : "6-digit code from your authenticator app"} htmlFor="code">
        <Input id="code" name="code" {...codeInput} inputMode={recovery ? "text" : "numeric"} placeholder={recovery ? "XXXX-XXXX" : "123 456"} />
      </Field>
      <Button type="submit" loading={pending} className="w-full">Verify and sign in</Button>
      <button type="button" onClick={() => setRecovery((r) => !r)} className="w-full text-center text-sm text-muted hover:text-fg">
        {recovery ? "Use the code from my app" : "Lost your phone? Use a recovery code"}
      </button>
    </form>
  );
}

function RecoveryCodes({ codes }: { codes: string[] }) {
  return (
    <div className="rounded-2xl border border-warning/40 bg-warning/5 p-4">
      <p className="text-sm font-semibold">Save these recovery codes now</p>
      <p className="mt-1 text-xs text-muted">Each works once if you lose your phone. They won&apos;t be shown again.</p>
      <ul className="mt-3 grid grid-cols-2 gap-2 font-mono text-sm">
        {codes.map((c) => <li key={c} className="rounded-lg bg-surface-2 px-3 py-1.5 text-center">{c}</li>)}
      </ul>
      <button type="button" onClick={() => navigator.clipboard?.writeText(codes.join("\n"))} className="mt-3 text-xs font-semibold text-accent hover:underline">Copy all</button>
    </div>
  );
}

/** Account → Security: turn two-step on/off, new recovery codes. */
export function TwoStepSettings({ enabled, hasPassword }: { enabled: boolean; hasPassword: boolean }) {
  const router = useRouter();
  const [setup, setSetup] = useState<TwoStepState>(null);
  const [starting, start] = useTransition();
  const [confirmState, confirm, confirming] = useActionState<TwoStepState, FormData>(confirmTwoStepAction, null);
  const [offState, turnOff, turningOff] = useActionState<TwoStepState, FormData>(disableTwoStepAction, null);
  const [codesState, newCodes, making] = useActionState<TwoStepState, FormData>(newRecoveryCodesAction, null);

  if (confirmState?.codes) {
    return (
      <div className="space-y-4">
        <FormSuccess message="Two-step sign-in is on. You'll be asked for a code each time you sign in." />
        <RecoveryCodes codes={confirmState.codes} />
        <Button onClick={() => router.refresh()}>I&apos;ve saved them</Button>
      </div>
    );
  }
  if (offState?.message) {
    return <FormSuccess message={offState.message} />;
  }

  if (enabled) {
    return (
      <div className="space-y-6">
        <p className="text-sm"><span className="font-semibold text-success">On.</span> <span className="text-muted">Sign-ins need a code from your authenticator app.</span></p>
        {codesState?.codes && <RecoveryCodes codes={codesState.codes} />}
        <form action={newCodes} className="space-y-3">
          <FormError message={codesState?.error} />
          <Field label="Current code (to make new recovery codes)" htmlFor="rc-code"><Input id="rc-code" name="code" {...codeInput} autoFocus={false} /></Field>
          <Button type="submit" variant="outline" loading={making}>New recovery codes</Button>
        </form>
        <form action={turnOff} className="space-y-3 border-t border-line pt-5">
          <FormError message={offState?.error} />
          <Field label="Current code (to turn two-step off)" htmlFor="off-code"><Input id="off-code" name="code" {...codeInput} autoFocus={false} /></Field>
          <Button type="submit" variant="danger" loading={turningOff}>Turn off two-step sign-in</Button>
        </form>
      </div>
    );
  }

  if (!setup?.setup) {
    return (
      <div className="space-y-3">
        <FormError message={setup?.error} />
        <p className="text-sm text-muted">Protect your account with a code from an authenticator app (Google Authenticator, Microsoft Authenticator, Authy…), even if someone learns your password.</p>
        <Button loading={starting} onClick={() => start(async () => setSetup(await startTwoStepAction()))}>Turn on two-step sign-in</Button>
      </div>
    );
  }

  const s = setup.setup;
  return (
    <div className="grid gap-6 sm:grid-cols-[200px_1fr]">
      <div>
        {/* QR is generated on the server from our own data (no external service). */}
        <div className="rounded-2xl bg-white p-3" dangerouslySetInnerHTML={{ __html: s.qrSvg }} aria-label="QR code for your authenticator app" role="img" />
        <a href={s.uri} className="mt-2 block text-center text-xs font-semibold text-accent sm:hidden">Open in authenticator app</a>
      </div>
      <form action={confirm} className="space-y-4">
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
          <li>Scan the QR code with your authenticator app.</li>
          <li>Or type this key: <span className="select-all break-all font-mono text-fg">{s.secret.match(/.{1,4}/g)?.join(" ")}</span></li>
          <li>Enter the 6-digit code it shows.</li>
        </ol>
        <FormError message={confirmState?.error} />
        <Field label="6-digit code" htmlFor="setup-code"><Input id="setup-code" name="code" {...codeInput} /></Field>
        {hasPassword && (
          <Field label="Your password" htmlFor="setup-pw" hint="Confirms it's really you.">
            <Input id="setup-pw" name="password" type="password" autoComplete="current-password" required />
          </Field>
        )}
        <Button type="submit" loading={confirming}>Confirm and turn on</Button>
      </form>
    </div>
  );
}
