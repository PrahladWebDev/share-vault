import { useId } from 'react';

/** Plain labelled input for compact forms, where a placeholder is useful. */
const Field = ({ label, hint, className = '', ...rest }) => {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="label">{label}</label>
      <input id={id} className="input-field" {...rest} />
      {hint && <p className="text-xs text-gray-500 mt-1.5">{hint}</p>}
    </div>
  );
};

export default Field;
