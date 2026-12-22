const SectionHeader = ({ icon: Icon, title, subtitle }) => (
  <div className="flex items-center gap-3 mb-6">
    <div className="h-10 w-10 rounded-2xl bg-brand-600/20 flex items-center justify-center flex-shrink-0">
      <Icon className="h-5 w-5 text-brand-300" />
    </div>
    <div>
      <h2 className="text-base font-semibold text-white leading-tight">{title}</h2>
      {subtitle && <p className="text-xs text-gray-500 mt-0.5">{subtitle}</p>}
    </div>
  </div>
);

export default SectionHeader;
