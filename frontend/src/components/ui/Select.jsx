import { useId } from 'react';

const Select = ({ label, className = '', children, ...rest }) => {
  const id = useId();
  return (
    <div className={className}>
      {label && <label htmlFor={id} className="label">{label}</label>}
      <select id={id} className="input-field !bg-vault-dark cursor-pointer" {...rest}>
        {children}
      </select>
    </div>
  );
};

export default Select;
