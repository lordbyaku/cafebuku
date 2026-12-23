// "Perlu perhatian" per outlet: shift lama yang lupa ditutup, order terbuka dari hari lalu, dan hari bisnis yang belum ditutup.
// Dipakai Dashboard Back Office (manager/pemilik), banner & menu Tutup hari di tablet.
import { businessDate } from '../lib/time.js';
const now = () => Date.now();

const LOOKBACK_DAYS = 60;
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/** outlets: baris outlet (id, name, tz_offset_min, day_cutoff_hour). Hanya hari SEBELUM hari bisnis berjalan yang dianggap terlambat. */
export function attentionFor(t, outlets) {
    const at = now();
    return outlets.map(o => {
        const today = businessDate(at, o.tz_offset_min, o.day_cutoff_hour);
        const since = addDays(today, -LOOKBACK_DAYS);
        const shifts = t.db.all("SELECT id, staff_name, business_date, opened_at, device_id FROM shifts WHERE outlet_id = ? AND status = 'open' AND business_date < ? ORDER BY opened_at", o.id, today);
        const orders = t.db.all("SELECT id, order_no, business_date, total, opened_at FROM orders INDEXED BY idx_orders_open WHERE outlet_id = ? AND status = 'open' AND business_date < ? ORDER BY opened_at LIMIT 20", o.id, today);
        const orderCount = orders.length < 20 ? orders.length : t.db.val("SELECT COUNT(*) FROM orders INDEXED BY idx_orders_open WHERE outlet_id = ? AND status = 'open' AND business_date < ?", o.id, today);
        // Hari yang ada aktivitas (penjualan atau shift) tetapi belum ditutup
        const days = t.db.all(`SELECT d, SUM(trx) AS trx, SUM(total) AS total FROM (
                SELECT business_date AS d, trx, total FROM sales_daily WHERE outlet_id = ? AND business_date >= ? AND business_date < ?
                UNION ALL SELECT business_date AS d, 0, 0 FROM shifts WHERE outlet_id = ? AND business_date >= ? AND business_date < ?
            ) WHERE d NOT IN (SELECT business_date FROM day_closes WHERE outlet_id = ? AND business_date >= ?) GROUP BY d ORDER BY d`,
            o.id, since, today, o.id, since, today, o.id, since).map(r => ({ business_date: r.d, trx: r.trx || 0, total: r.total || 0 }));
        return {
            outlet_id: o.id, outlet_name: o.name, today,
            today_closed: !!t.db.one('SELECT 1 AS x FROM day_closes WHERE outlet_id = ? AND business_date = ?', o.id, today),
            stale_shifts: shifts, stale_orders: orders, stale_order_count: orderCount, unclosed_days: days
        };
    });
}

/** Ada sesuatu yang perlu ditindaklanjuti di outlet ini? */
export const needsAttention = x => x.stale_shifts.length > 0 || x.stale_order_count > 0 || x.unclosed_days.length > 0;
