import { Link } from 'react-router-dom';

const LegalLinks = ({ className = '' }) => (
  <nav aria-label="Legal" className={`flex justify-center gap-5 text-xs text-gray-500 ${className}`}>
    <Link to="/privacy" className="hover:text-white transition-colors">Privacy Policy</Link>
    <Link to="/terms" className="hover:text-white transition-colors">Terms of Service</Link>
  </nav>
);

export default LegalLinks;
