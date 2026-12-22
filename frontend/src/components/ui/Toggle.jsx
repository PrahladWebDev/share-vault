const Toggle = ({ checked, onChange, label, description, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className="flex items-center justify-between gap-4 w-full text-left disabled:opacity-50"
  >
    <span>
      <span className="block text-sm font-medium text-gray-200">{label}</span>
      {description && <span className="block text-xs text-gray-500 mt-0.5">{description}</span>}
    </span>
    <span className={`relative h-6 w-11 rounded-full flex-shrink-0 transition-colors ${checked ? 'bg-brand-600' : 'bg-vault-muted'}`}>
      <span className={`absolute top-1 left-1 h-4 w-4 rounded-full bg-white transition-transform ${checked ? 'translate-x-5' : ''}`} />
    </span>
  </button>
);

export default Toggle;
