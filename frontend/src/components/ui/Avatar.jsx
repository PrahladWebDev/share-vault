import { useEffect, useState } from 'react';

/** Profile photo, falling back to the first letter of the name. */
const Avatar = ({ user }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [user?.avatarUrl]);

  if (user?.avatarUrl && !failed) {
    return (
      <img
        src={user.avatarUrl}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-10 h-10 rounded-full object-cover flex-shrink-0"
      />
    );
  }
  return (
    <div className="w-10 h-10 rounded-full bg-brand-600 flex items-center justify-center text-sm font-semibold text-white flex-shrink-0">
      {user?.name?.[0]?.toUpperCase()}
    </div>
  );
};

export default Avatar;
