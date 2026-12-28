import { useState } from "react";
import { Check, Copy, Eye, EyeOff, KeyRound, RefreshCw } from "lucide-react";
import {
  estimateStrength,
  generatePassphrase,
  generateRandomPassword,
} from "../lib/crypto/password";

interface PasswordInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  showGenerator?: boolean;
  showStrength?: boolean;
}

export function PasswordInput({
  id,
  label,
  value,
  onChange,
  placeholder = "Enter strong password...",
  showGenerator = true,
  showStrength = true,
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const [copied, setCopied] = useState(false);
  const strength = estimateStrength(value);

  const handleCopy = async () => {
    if (!value) return;
    await navigator.clipboard?.writeText(value).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-medium text-muted">
        {label}
      </label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <input
            id={id}
            type={visible ? "text" : "password"}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            className="input pr-16 font-mono text-xs"
            autoComplete="new-password"
          />
          <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
            {value ? (
              <button
                type="button"
                onClick={handleCopy}
                title="Copy password"
                className="rounded p-1 text-muted hover:text-fg"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setVisible((v) => !v)}
              title={visible ? "Hide password" : "Show password"}
              className="rounded p-1 text-muted hover:text-fg"
            >
              {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
        {showGenerator ? (
          <>
            <button
              type="button"
              className="btn-secondary shrink-0 px-2.5 text-xs"
              title="Generate Diceware passphrase"
              onClick={() => {
                setVisible(true);
                onChange(generatePassphrase(5));
              }}
            >
              <KeyRound className="h-3.5 w-3.5" />
              Words
            </button>
            <button
              type="button"
              className="btn-secondary shrink-0 px-2.5 text-xs"
              title="Generate random password"
              onClick={() => {
                setVisible(true);
                onChange(generateRandomPassword(24));
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </>
        ) : null}
      </div>
      {showStrength ? (
        <div className="space-y-1">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
            <div
              className={`h-full transition-all duration-200 ${strength.colorClass}`}
              style={{ width: `${strength.score}%` }}
            />
          </div>
          <p className="text-[11px] text-muted">Strength: {strength.label}</p>
        </div>
      ) : null}
    </div>
  );
}
