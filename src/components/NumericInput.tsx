import React, { useLayoutEffect, useRef } from 'react';

export interface NumericInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'type' | 'value' | 'onChange' | 'inputMode'
  > {
  /** Raw numeric string (digits only, e.g. "82788") or number */
  value: string | number;
  /** Called with raw digits string (e.g. "82788") or "" when cleared */
  onValueChange: (rawDigits: string) => void;
}

function toRawDigits(val: string | number | null | undefined): string {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    return String(Math.max(0, Math.round(val)));
  }
  const digits = val.replace(/\D/g, '');
  if (!digits) return '';
  // Remove leading zeros except when the entire value is zero
  return digits.replace(/^0+(?=\d)/, '');
}

function formatThousandDots(rawDigits: string): string {
  if (!rawDigits) return '';
  return rawDigits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function caretIndexForDigitCount(formatted: string, targetDigits: number): number {
  if (targetDigits <= 0) return 0;
  let count = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (formatted[i] >= '0' && formatted[i] <= '9') {
      count++;
      if (count >= targetDigits) return i + 1;
    }
  }
  return formatted.length;
}

/**
 * Input angka rupiah/kuantitas tanpa batas HTML5 `step` dan dengan pemisah
 * ribuan titik otomatis format Indonesia (mis. 82.788, 9.000, 1.250.000).
 */
export function NumericInput({
  value,
  onValueChange,
  onFocus,
  ...rest
}: NumericInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingDigitsBeforeRef = useRef<number | null>(null);

  const raw = toRawDigits(value);
  const formatted = formatThousandDots(raw);

  useLayoutEffect(() => {
    const el = inputRef.current;
    const target = pendingDigitsBeforeRef.current;
    if (!el || target === null) return;
    pendingDigitsBeforeRef.current = null;
    if (document.activeElement === el) {
      const nextPos = caretIndexForDigitCount(el.value, target);
      try {
        el.setSelectionRange(nextPos, nextPos);
      } catch {
        // Ignore selection errors on unsupported browsers
      }
    }
  }, [formatted]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextText = e.target.value;
    const selStart = e.target.selectionStart ?? nextText.length;
    const rawBefore = nextText.slice(0, selStart).replace(/\D/g, '');
    const allRaw = nextText.replace(/\D/g, '');
    const normalizedAll = allRaw ? allRaw.replace(/^0+(?=\d)/, '') : '';
    const leadingZerosStripped = allRaw.length - normalizedAll.length;
    const digitsBefore = Math.max(0, rawBefore.length - leadingZerosStripped);

    pendingDigitsBeforeRef.current = digitsBefore;
    onValueChange(normalizedAll);
  };

  return (
    <input
      {...rest}
      ref={inputRef}
      type="text"
      inputMode="numeric"
      value={formatted}
      onChange={handleChange}
      onFocus={onFocus}
    />
  );
}
