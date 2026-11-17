import type { ShopEarnings } from '@/lib/types';

/**
 * The web's EstimatedEarnings: credits at the credit's value, less the fee that
 * kind of sale is charged (the server sends it with each form, XCUT-11).
 */
export function estimate(credits: string | number, earnings: ShopEarnings) {
  const fee = Number.isFinite(earnings.platform_fee_percentage)
    ? Math.min(100, Math.max(0, earnings.platform_fee_percentage))
    : 25;
  const value = Math.max(0, Number(credits) || 0) * Math.max(0, earnings.credit_value_lsl || 0) * (1 - fee / 100);

  return `M${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
