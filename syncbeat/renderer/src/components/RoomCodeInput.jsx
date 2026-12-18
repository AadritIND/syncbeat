import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { cleanCodeInput } from '../lib/util.js';

const LENGTH = 6;

function charsFromValue(value) {
  const clean = cleanCodeInput(value).slice(0, LENGTH);
  return Array.from({ length: LENGTH }, (_, index) => clean[index] || '');
}

const RoomCodeInput = forwardRef(function RoomCodeInput(
  { value = '', onChange, disabled = false, invalid = false, id, autoFocus = false, label = 'Room code' },
  ref
) {
  const inputsRef = useRef([]);
  const [chars, setChars] = useState(() => charsFromValue(value));

  // Keep internal slots in sync with external values (prefill, clear, invite link)
  // without collapsing gaps the user creates while editing a middle box.
  useEffect(() => {
    const compact = chars.join('');
    if (value !== compact) setChars(charsFromValue(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useImperativeHandle(ref, () => ({
    focus() {
      const firstEmpty = chars.findIndex((char) => !char);
      const target = inputsRef.current[firstEmpty >= 0 ? firstEmpty : LENGTH - 1];
      target?.focus();
      target?.select?.();
    },
  }));

  const commit = (nextChars, focusIndex) => {
    setChars(nextChars);
    onChange?.(nextChars.join(''));
    if (focusIndex != null) {
      window.requestAnimationFrame(() => {
        const target = inputsRef.current[focusIndex];
        target?.focus();
        target?.select?.();
      });
    }
  };

  const handleChange = (index, raw) => {
    const cleaned = cleanCodeInput(raw);
    if (cleaned.length > 1) {
      const nextChars = charsFromValue(cleaned);
      commit(nextChars, Math.min(cleaned.length, LENGTH - 1));
      return;
    }
    const char = cleaned.slice(-1);
    const nextChars = [...chars];
    nextChars[index] = char;
    commit(nextChars, char ? Math.min(index + 1, LENGTH - 1) : index);
  };

  const handleKeyDown = (index, event) => {
    if (event.key === 'Backspace' && !chars[index] && index > 0) {
      event.preventDefault();
      const nextChars = [...chars];
      nextChars[index - 1] = '';
      commit(nextChars, index - 1);
    } else if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault();
      inputsRef.current[index - 1]?.focus();
      inputsRef.current[index - 1]?.select?.();
    } else if (event.key === 'ArrowRight' && index < LENGTH - 1) {
      event.preventDefault();
      inputsRef.current[index + 1]?.focus();
      inputsRef.current[index + 1]?.select?.();
    } else if (event.key === 'Delete') {
      event.preventDefault();
      const nextChars = [...chars];
      nextChars[index] = '';
      commit(nextChars, index);
    } else if (event.key === 'Enter') {
      const form = event.currentTarget.form;
      if (form) {
        event.preventDefault();
        form.requestSubmit();
      }
    }
  };

  const handlePaste = (index, event) => {
    event.preventDefault();
    const text = event.clipboardData?.getData('text') || '';
    const cleaned = cleanCodeInput(text).slice(0, LENGTH);
    if (!cleaned) return;
    const nextChars = charsFromValue(cleaned);
    commit(nextChars, Math.min(cleaned.length, LENGTH - 1));
  };

  return (
    <div
      className={`room-code-input ${invalid ? 'is-invalid' : ''} ${disabled ? 'is-disabled' : ''}`.trim()}
      role="group"
      aria-label={label}
    >
      {chars.map((char, index) => (
        <input
          key={index}
          ref={(node) => {
            inputsRef.current[index] = node;
          }}
          id={index === 0 ? id : undefined}
          className={`room-code-box ${char ? 'is-filled' : ''}`.trim()}
          type="text"
          inputMode="text"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck="false"
          maxLength={1}
          value={char}
          disabled={disabled}
          autoFocus={autoFocus && index === 0}
          aria-label={`${label} character ${index + 1}`}
          aria-invalid={invalid || undefined}
          onChange={(event) => handleChange(index, event.target.value)}
          onKeyDown={(event) => handleKeyDown(index, event)}
          onPaste={(event) => handlePaste(index, event)}
          onFocus={(event) => event.target.select()}
        />
      ))}
    </div>
  );
});

export default RoomCodeInput;
