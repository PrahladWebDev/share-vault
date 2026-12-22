import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Zap } from 'lucide-react';
import { filesAPI } from '../../api/files';
import { miscAPI, useConfig } from '../../api/misc';
import { useAuth } from '../../context/AuthContext';
import { formatBytes, formatDate, getErrorMessage } from '../../utils/formatters';
import { loadScript } from '../auth/GoogleButton';
import Spinner from '../ui/Spinner';
import SectionHeader from './SectionHeader';

/** Hidden unless the server has Razorpay keys and a price. */
const PlanSettings = () => {
  const { pro } = useConfig();
  const { user, isAdmin, updateUser } = useAuth();
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const { data: limit } = useQuery({
    queryKey: ['upload-limit'],
    queryFn: () => filesAPI.getUploadLimit().then((r) => r.data.data),
  });
  if (!pro || isAdmin) return null;
  const isPro = limit?.plan === 'pro';

  const buy = async () => {
    setBusy(true);
    try {
      await loadScript('https://checkout.razorpay.com/v1/checkout.js');
      const { data } = await miscAPI.createOrder();
      const order = data.data;
      new window.Razorpay({
        key: order.keyId,
        order_id: order.orderId,
        amount: order.amount,
        currency: order.currency,
        name: 'ShareVault',
        description: `Pro for ${pro.days} days`,
        prefill: { name: user.name, email: user.email },
        modal: { ondismiss: () => setBusy(false) },
        handler: async (response) => {
          try {
            const res = await miscAPI.verifyPayment(response);
            updateUser(res.data.data.user);
            qc.invalidateQueries();
            toast.success('Pro is active. Thank you!');
          } catch (err) {
            toast.error(`${getErrorMessage(err)}. If you were charged, Pro will turn on by itself in a few minutes`);
          } finally {
            setBusy(false);
          }
        },
      }).open();
    } catch (err) {
      toast.error(getErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <div className="card !p-6 mb-5">
      <SectionHeader icon={Zap} title="Plan" subtitle={isPro ? `Pro until ${formatDate(user.planExpiresAt)}` : 'You are on the free plan'} />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <ul className="text-sm text-gray-300 space-y-1">
          <li>{pro.dailyUploads} uploads a day</li>
          <li>Files up to {formatBytes(pro.maxFileSize, 0)}</li>
          <li>Links that last up to {Math.round(pro.maxExpiryHours / 24)} days</li>
        </ul>
        <button type="button" onClick={buy} disabled={busy} className="btn-primary">
          {busy ? <Spinner size="sm" /> : `${isPro ? 'Add' : 'Get Pro:'} ${pro.days} days for ₹${pro.priceInr}`}
        </button>
      </div>
      <p className="text-xs text-gray-500 mt-4">One-time payment. It doesn't renew by itself.</p>
    </div>
  );
};

export default PlanSettings;
