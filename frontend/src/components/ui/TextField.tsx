import {
  useId,
  useState,
  type InputHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { cx } from './cx';
import { Icon, type IconName } from './Icon';

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  mono?: boolean;
  icon?: IconName;
}

const PASSWORD_ATTRS = {
  spellCheck: false,
  autoCapitalize: 'none',
  autoCorrect: 'off',
} as const;

function VisibilityToggle({
  visible,
  disabled,
  onToggle,
}: Readonly<{ visible: boolean; disabled?: boolean; onToggle: () => void }>) {
  const label = visible ? 'Ascunde parola' : 'Arată parola';
  return (
    <button
      type="button"
      className="spv-input-toggle"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onToggle}
    >
      <Icon name={visible ? 'eyeOff' : 'eye'} />
    </button>
  );
}

export function TextField({
  label,
  hint,
  error,
  mono,
  icon,
  className,
  id,
  type,
  ...rest
}: Readonly<TextFieldProps>) {
  const auto = useId();
  const inputId = id ?? auto;
  const hintId = `${inputId}-hint`;
  const isPassword = type === 'password';
  const [visible, setVisible] = useState(false);
  const input = (
    <input
      {...rest}
      {...(isPassword ? PASSWORD_ATTRS : null)}
      type={isPassword && visible ? 'text' : type}
      id={inputId}
      className={cx('spv-input', mono && 'spv-input-mono')}
      aria-invalid={error ? true : undefined}
      aria-describedby={error || hint ? hintId : undefined}
    />
  );
  return (
    <div className={cx('spv-field', error && 'spv-field-invalid', className)}>
      {label ? (
        <label className="spv-field-label" htmlFor={inputId}>
          {label}
        </label>
      ) : null}
      {icon || isPassword ? (
        <div
          className={cx(
            'spv-input-wrap',
            isPassword && 'spv-input-has-toggle',
          )}
        >
          {icon ? <Icon name={icon} /> : null}
          {input}
          {isPassword ? (
            <VisibilityToggle
              visible={visible}
              disabled={rest.disabled}
              onToggle={() => setVisible((v) => !v)}
            />
          ) : null}
        </div>
      ) : (
        input
      )}
      {error || hint ? (
        <div id={hintId} className="spv-field-hint">
          {error ?? hint}
        </div>
      ) : null}
    </div>
  );
}

export interface TextAreaFieldProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string;
  mono?: boolean;
}

export function TextAreaField({
  label,
  hint,
  error,
  mono,
  className,
  id,
  ...rest
}: Readonly<TextAreaFieldProps>) {
  const auto = useId();
  const inputId = id ?? auto;
  const hintId = `${inputId}-hint`;
  return (
    <div className={cx('spv-field', error && 'spv-field-invalid', className)}>
      {label ? (
        <label className="spv-field-label" htmlFor={inputId}>
          {label}
        </label>
      ) : null}
      <textarea
        {...rest}
        id={inputId}
        className={cx('spv-input', 'spv-textarea', mono && 'spv-input-mono')}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? hintId : undefined}
      />
      {error || hint ? (
        <div id={hintId} className="spv-field-hint">
          {error ?? hint}
        </div>
      ) : null}
    </div>
  );
}
