import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  DentalOrder,
  MaterialPriceConfig,
  ClinicMaterialPriceRow,
  DebtPaymentRecord,
  ClinicDebtRecord,
  ClinicPartner,
  CashflowTransaction,
  DeliveryRecord,
  LabProfileConfig,
} from './types/dental';
import {
  saveOrders,
  createOrder,
  getClinicPartners,
  updateOrder,
  deleteOrder,
  saveMaterialPrices,
  saveClinicDebts,
  saveDebtPayments,
  saveDeliveries,
  saveCashflows,
  saveLabProfile,
} from './services/storage';
import {
  getUnitPriceForMaterial,
  extractMonthYear,
  sortMonthYearsDesc,
  getPreviousMonthYear,
  MATERIAL_PRICES_SEED_VERSION,
  seedMaterialPricesFromDefaults,
  resolveMaterialPricesForClinic,
  applyCatalogPricesToOrderData,
  attachClinicMetaToPrices,
  clinicIdForPartner,
  clinicMaterialPriceKey,
  materialConfigsFromClinicRows,
} from './utils/financeUtils';
import { calculateDebtRows, normalizeClinicName, DEBT_START_MONTH, debtMonthValue } from './utils/debtLedger';
import { sortOrdersForInvoicePdf } from './utils/orderSort';
import { collectMonthYears } from './utils/calendarMonth';
import { SelectedPeriodProvider, useSelectedPeriod } from './hooks/SelectedPeriodProvider';
import { buildClinicPartnerIndex, createClinicNameResolver, getClinicOptions, prepareClinicPartnerChange } from './utils/clinicPartners';
import { Header, NavTab } from './components/Header';
import { DashboardView } from './components/DashboardView';
import { RevenueView } from './components/RevenueView';
import { ProfitView } from './components/ProfitView';
import { PROFIT_EXPENSE_CATEGORIES, isManualProfitExpense, type ProfitExpenseInput, type ProfitFixedExpense, type ProfitFixedExpenseInput } from './utils/profit';
import { saveProfitFixedCost, subscribeProfitCosts } from './services/profitCosts';
import { OrderListView } from './components/OrderListView';
import { DebtManagementView } from './components/DebtManagementView';
import { CashflowView } from './components/CashflowView';
import { DeliveryManagementView } from './components/DeliveryManagementView';
import { PayrollView } from './components/PayrollView';
import { SettingsView, SettingsSubTab } from './components/SettingsView';
import { WarrantyCardModal } from './components/WarrantyCardModal';
import { LabTicketModal } from './components/LabTicketModal';
import { OrderFormModal } from './components/OrderFormModal';
import { InvoicePdfModal } from './components/InvoicePdfModal';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { Loader2 } from 'lucide-react';
import { signOut } from 'firebase/auth';
import { auth } from './lib/firebase';
import type { UserProfile } from './types/user';
import { AuthGate } from './components/AuthGate';
import { DemoDashboardPage } from './components/DemoDashboardPage';
import { isDemoDashboardLocation } from './utils/demoDashboardRoute';
import type { SaleCommission } from './types/commission';
import {
  saveCommission,
  saveCommissions,
  deleteCommission,
  deleteCommissions,
  subscribeCommissions,
} from './services/commissions';
import type { EmployeePayroll } from './types/payroll';
import { subscribePayrolls, savePayrollRecord, deletePayrollRecord } from './services/payrolls';
import { accountError, createAccount, subscribeUsers, updateAccount } from './services/userAccounts';
import { commitWorkspaceChanges, saveWorkspaceRecord, deleteWorkspaceRecord, subscribeWorkspaceData, WorkspaceChange } from './services/workspaceData';
import { formatSaveError, newStableId } from './utils/reliableSave';
import { buildOrderDuplicateInput } from './utils/orderDuplicate';
import { NotificationProvider, useNotify } from './components/AppNotifications';

export default function App() {
  return (
    <NotificationProvider>
      <AuthGate>
        {(profile) => (
          <SelectedPeriodProvider>
            <Workspace key={profile.uid} profile={profile} />
          </SelectedPeriodProvider>
        )}
      </AuthGate>
    </NotificationProvider>
  );
}

function changedFields<T extends object>(before: T, after: T) {
  return Object.fromEntries((Object.keys(after) as (keyof T)[])
    .filter((key) => !Object.is(before[key], after[key]))
    .map((key) => [key, after[key]]));
}

function loadNavigationSession(key: string, isAdmin: boolean): { activeTab: NavTab; settingsSubTab: SettingsSubTab } {
  const fallback = { activeTab: 'dashboard' as NavTab, settingsSubTab: 'clinics' as SettingsSubTab };
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    const tabs: NavTab[] = ['dashboard', 'revenue', 'orders', 'debt', 'cashflow', 'delivery', 'profit', 'payroll', 'settings'];
    const subTabs: SettingsSubTab[] = ['clinics', 'fdichart', 'materials', 'warranty', 'profile', 'users', 'commissions', 'payroll', 'history'];
    const restrictedSubTab = !isAdmin && (saved?.settingsSubTab === 'users' || saved?.settingsSubTab === 'commissions' || saved?.settingsSubTab === 'payroll' || saved?.settingsSubTab === 'history');
    const restrictedMainTab = !isAdmin && (saved?.activeTab === 'payroll' || saved?.activeTab === 'profit');
    return {
      activeTab: tabs.includes(saved?.activeTab) && !restrictedMainTab ? saved.activeTab : fallback.activeTab,
      settingsSubTab: subTabs.includes(saved?.settingsSubTab) && !restrictedSubTab ? saved.settingsSubTab : fallback.settingsSubTab,
    };
  } catch {
    return fallback;
  }
}

function Workspace({ profile }: { profile: UserProfile }) {
  const { notify } = useNotify();
  const { setSelectedPeriod } = useSelectedPeriod();
  const [orders, setOrders] = useState<DentalOrder[]>([]);
  const [materialPrices, setMaterialPrices] = useState<MaterialPriceConfig[]>([]);
  const [clinicMaterialPrices, setClinicMaterialPrices] = useState<ClinicMaterialPriceRow[]>([]);
  const [clinicDebts, setClinicDebts] = useState<ClinicDebtRecord[]>([]);
  const [debtPayments, setDebtPayments] = useState<DebtPaymentRecord[]>([]);
  const [deliveries, setDeliveries] = useState<DeliveryRecord[]>([]);
  const [cashflows, setCashflows] = useState<CashflowTransaction[]>([]);
  const [clinicPartners, setClinicPartners] = useState<ClinicPartner[]>([]);
  const [labProfile, setLabProfile] = useState<LabProfileConfig>({ labName: '', tagline: '', hotline: '', address: '', email: '', bankName: '', bankAccountNumber: '', bankAccountHolder: '', directorName: '' });
  const [loading, setLoading] = useState(true);
  const [syncError, setSyncError] = useState('');
  const seedingMaterialPricesRef = useRef(false);
  const seedCommitFailedRef = useRef(false);
  const [pendingWrites, setPendingWrites] = useState(0);
  const duplicateOpsRef = useRef(new Map<string, string>());
  const duplicateBusyRef = useRef(new Set<string>());
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState('');
  const clinicDiscountRates = useMemo(() => new Map(
    Array.from(buildClinicPartnerIndex(clinicPartners), ([key, partner]) => [key, partner.discountPercent ?? 0])
  ), [clinicPartners]);
  const [storedCommissions, setCommissions] = useState<SaleCommission[]>([]);
  const commissions = useMemo(() => {
    const resolveName = createClinicNameResolver(clinicPartners);
    return storedCommissions.map((record) => ({ ...record, clinicName: resolveName(record.clinicName) }));
  }, [storedCommissions, clinicPartners]);
  const [commissionsLoading, setCommissionsLoading] = useState(true);
  const [commissionsError, setCommissionsError] = useState('');
  const [payrolls, setPayrolls] = useState<EmployeePayroll[]>([]);
  const [payrollsLoading, setPayrollsLoading] = useState(true);
  const [payrollsError, setPayrollsError] = useState('');
  const [profitFixedExpenses, setProfitFixedExpenses] = useState<ProfitFixedExpense[]>([]);
  const [profitCostsLoading, setProfitCostsLoading] = useState(true);
  const [profitCostsError, setProfitCostsError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const ownerId = profile.workspaceOwnerId;
  const isReadOnly = profile.role === 'viewer';

  function write(action: Promise<void>) {
    if (isReadOnly) return;
    setPendingWrites((count) => count + 1);
    setSyncError('');
    void action.catch((error) => {
      setSyncError(formatSaveError(error));
      setRefresh((value) => value + 1);
    }).finally(() => setPendingWrites((count) => count - 1));
  }

  async function writeAwaited(action: Promise<void>): Promise<void> {
    if (isReadOnly) throw new Error('Tài khoản chỉ có quyền xem.');
    setPendingWrites((count) => count + 1);
    setSyncError('');
    try {
      await action;
    } catch (error) {
      const message = formatSaveError(error);
      setSyncError(message);
      throw new Error(message);
    } finally {
      setPendingWrites((count) => count - 1);
    }
  }



  // Theme state (Light / 2026 Dark)
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('at_dental_theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      localStorage.setItem('at_dental_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('at_dental_theme', 'light');
    }
  }, [isDark]);

  // Navigation state
  const navigationStorageKey = `at_dental_navigation:${ownerId}:${profile.uid}`;
  const [activeTab, setActiveTab] = useState<NavTab>(() => loadNavigationSession(navigationStorageKey, profile.role === 'admin').activeTab);
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>(() => loadNavigationSession(navigationStorageKey, profile.role === 'admin').settingsSubTab);

  useEffect(() => {
    try {
      localStorage.setItem(navigationStorageKey, JSON.stringify({ activeTab, settingsSubTab }));
    } catch {
      // Navigation remains usable when browser storage is unavailable.
    }
  }, [navigationStorageKey, activeTab, settingsSubTab]);

  useEffect(() => {
    if (profile.role !== 'admin') {
      if (settingsSubTab === 'users' || settingsSubTab === 'commissions' || settingsSubTab === 'payroll' || settingsSubTab === 'history') {
        setSettingsSubTab('clinics');
      }
      if (activeTab === 'payroll' || activeTab === 'profit') {
        setActiveTab('dashboard');
      }
    }
  }, [profile.role, settingsSubTab, activeTab]);

  // Cross-view filters. The kỳ itself lives in SelectedPeriodProvider;
  // revenueOpenAllMonths is a one-shot "Tất cả các tháng" view for Doanh thu.
  const [revenueClinicFilter, setRevenueClinicFilter] = useState<string>('');
  const [revenueOpenAllMonths, setRevenueOpenAllMonths] = useState(false);
  const [warrantyLookupCode, setWarrantyLookupCode] = useState<string>('');

  useEffect(() => {
    if (activeTab !== 'revenue' && revenueOpenAllMonths) setRevenueOpenAllMonths(false);
  }, [activeTab, revenueOpenAllMonths]);

  // Modals state
  const [warrantyModalOrder, setWarrantyModalOrder] = useState<DentalOrder | null>(null);
  const [ticketModalOrder, setTicketModalOrder] = useState<DentalOrder | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<DentalOrder | null>(null);
  const [createdOrder, setCreatedOrder] = useState<Pick<DentalOrder, 'id' | 'monthYear'> | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  // Global keyboard shortcut Cmd/Ctrl + K
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // PDF Invoice Modal state
  const [invoiceModalData, setInvoiceModalData] = useState<{
    isOpen: boolean;
    orders: DentalOrder[];
    clinicName: string;
    monthYear: string;
    paidAmount: number;
    shippingFeeTotal: number;
    previousMonthDebt: number;
    additionalCharges: number;
    discountAmount: number;
    openingAdjustment: number;
    orderSubtotal?: number;
    previousMonthLabel: string;
  }>({
    isOpen: false,
    orders: [],
    clinicName: '',
    monthYear: '',
    paidAmount: 0,
    shippingFeeTotal: 0,
    previousMonthDebt: 0,
    additionalCharges: 0,
    discountAmount: 0,
    openingAdjustment: 0,
    previousMonthLabel: '',
  });

  useEffect(() => {
    setLoading(true);
    let importingPartners = false;
    seedingMaterialPricesRef.current = false;
    seedCommitFailedRef.current = false;
    return subscribeWorkspaceData(ownerId, (data) => {
      const migrationKey = 'at_dental_partners_migrated_' + ownerId;
      if (profile.uid === ownerId && !importingPartners && localStorage.getItem(migrationKey) !== 'done') {
        const partnerIndex = buildClinicPartnerIndex(data.partners);
        const localPartners = getClinicPartners().filter((partner) =>
          !partnerIndex.has(normalizeClinicName(partner.name))
        );
        importingPartners = true;
        const migrate = async () => {
          for (const partner of localPartners) {
            const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(partner.name.trim().toLowerCase()));
            const id = 'partner_' + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
            await saveWorkspaceRecord('clinicPartners', id, partner, ownerId, true);
          }
          localStorage.setItem(migrationKey, 'done');
        };
        void migrate().catch(() => setSyncError('Chưa chuyển được đối tác đã lưu trên máy. Bấm tải lại dữ liệu để thử lại.'));
      }

      // Owner or admin can seed the sheet catalog into the materials table.
      // Always push seeded.next into React state + localStorage immediately so the table
      // shows the sheet even if Firestore rules only allow the workspace owner to write.
      const pricesSeedKey = `at_dental_material_prices_seed_${MATERIAL_PRICES_SEED_VERSION}_${ownerId}`;
      const canSeedMaterials = profile.uid === ownerId || profile.role === 'admin';
      const seedPending = canSeedMaterials && localStorage.getItem(pricesSeedKey) !== 'done';

      if (seedPending) {
        const seeded = seedMaterialPricesFromDefaults(data.prices);
        saveMaterialPrices(seeded.next);
        setMaterialPrices(seeded.next);

        if (!seeded.changed) {
          localStorage.setItem(pricesSeedKey, 'done');
        } else if (!seedingMaterialPricesRef.current && !seedCommitFailedRef.current) {
          seedingMaterialPricesRef.current = true;
          const changes: WorkspaceChange[] = seeded.next.map((price) => ({
            collection: 'materialPrices' as const,
            id: price.id,
            data: price,
            isNew: !data.prices.some((old) => old.id === price.id),
          }));
          for (const old of data.prices) {
            if (!seeded.next.some((price) => price.id === old.id)) {
              changes.push({ collection: 'materialPrices', id: old.id });
            }
          }
          void commitWorkspaceChanges(ownerId, changes)
            .then(() => {
              saveMaterialPrices(seeded.next);
              localStorage.setItem(pricesSeedKey, 'done');
              seedingMaterialPricesRef.current = false;
              seedCommitFailedRef.current = false;
            })
            .catch(() => {
              seedingMaterialPricesRef.current = false;
              seedCommitFailedRef.current = true;
              setSyncError('Chưa cập nhật được bảng giá vật liệu sứ lên máy chủ. Bảng trên máy đã theo sheet — bấm tải lại dữ liệu để thử đồng bộ lại.');
            });
        }
      } else if (!seedingMaterialPricesRef.current) {
        setMaterialPrices(data.prices);
      }

      setOrders(data.orders);
      setClinicMaterialPrices(data.clinicPrices || []);
      setClinicDebts(data.debts);
      setDebtPayments(data.payments);
      setDeliveries(data.deliveries);
      setCashflows(data.cashflows);
      setClinicPartners(data.partners);
      setLabProfile(data.profile);
      setLoading(false);
    }, (error) => setSyncError(formatSaveError(error, 'Không tải được dữ liệu workspace.')));
  }, [ownerId, profile.uid, profile.role, refresh]);

  useEffect(() => {
    if (profile.role !== 'admin') {
      setUsers([]);
      return;
    }
    setUsersLoading(true);
    setUsersError('');
    return subscribeUsers(ownerId, (records) => {
      setUsers(records);
      setUsersLoading(false);
    }, () => {
      const message = 'Không đọc được danh sách tài khoản.';
      setUsersError(message);
      setUsersLoading(false);
      setSyncError(message);
    });
  }, [ownerId, profile.role]);

  useEffect(() => {
    setCommissions([]);
    if (profile.role !== 'admin') return;
    setCommissionsLoading(true);
    setCommissionsError('');
    return subscribeCommissions(ownerId, (records) => {
      setCommissions(records);
      setCommissionsLoading(false);
    }, () => {
      setCommissionsError('Không tải được cấu hình hoa hồng. Vui lòng tải lại trang.');
      setCommissionsLoading(false);
    });
  }, [ownerId, profile.role]);

  useEffect(() => {
    setPayrolls([]);
    if (profile.role !== 'admin') return;
    setPayrollsLoading(true);
    setPayrollsError('');
    return subscribePayrolls(ownerId, (records) => {
      setPayrolls(records);
      setPayrollsLoading(false);
    }, (msg) => {
      setPayrollsError(msg);
      setPayrollsLoading(false);
    });
  }, [ownerId, profile.role]);

  useEffect(() => {
    setProfitFixedExpenses([]);
    setProfitCostsError('');
    setProfitCostsLoading(profile.role === 'admin');
    if (profile.role !== 'admin') return;
    return subscribeProfitCosts(ownerId, (records) => {
      setProfitFixedExpenses(records);
      setProfitCostsLoading(false);
    }, (message) => {
      setProfitCostsError(message);
      setProfitCostsLoading(false);
    });
  }, [ownerId, profile.role]);

  const availableMonths = useMemo(
    () => collectMonthYears(orders.map((order) => order.monthYear)),
    [orders],
  );

  const persistClinicPartner = async (originalName: string | null, input: ClinicPartner, archived = false) => {
    if (isReadOnly) throw new Error('Tài khoản chỉ có quyền xem.');
    const { existing, identityKey, data } = prepareClinicPartnerChange(clinicPartners, orders, input, originalName, archived);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([ownerId, identityKey])));
    const id = existing?.id || 'partner_' + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    setPendingWrites((count) => count + 1);
    try {
      await saveWorkspaceRecord('clinicPartners', id, data, ownerId, !existing?.id);
    } finally {
      setPendingWrites((count) => count - 1);
    }
  };

  const addClinicPartner = (partner: ClinicPartner) => persistClinicPartner(null, partner);
  const updateClinicPartner = (originalName: string, partner: ClinicPartner) => persistClinicPartner(originalName, partner);
  const deleteClinicPartner = (clinicName: string) => {
    const existing = buildClinicPartnerIndex(clinicPartners).get(normalizeClinicName(clinicName));
    return persistClinicPartner(clinicName, {
      name: existing?.name || clinicName,
      address: '',
      phone: '',
      discountPercent: 0,
    }, true);
  };

  const clinicOptions = useMemo(() => getClinicOptions(orders, clinicPartners), [orders, clinicPartners]);

  const clinicNames = useMemo(() => clinicOptions.map(({ name }) => name), [clinicOptions]);

  const handleTabChange = (tab: NavTab, subTab?: SettingsSubTab) => {
    setActiveTab(tab);
    if (subTab) {
      setSettingsSubTab(subTab);
    }
  };

  const pricesForOrderClinic = (clinicName: string) =>
    resolveMaterialPricesForClinic(clinicName, materialPrices, clinicMaterialPrices);

  // Order CRUD
  const handleSaveOrder = async (orderData: Partial<DentalOrder>) => {
    if (isReadOnly) throw new Error('Tài khoản chỉ có quyền xem.');
    if (editingOrder && editingOrder.id) {
      const clinicName = orderData.clinicName ?? editingOrder.clinicName;
      const material = orderData.material ?? editingOrder.material;
      const clinicOrMaterialChanged =
        clinicMaterialPriceKey(clinicName) !== clinicMaterialPriceKey(editingOrder.clinicName) ||
        (material || '').trim().toLowerCase() !== (editingOrder.material || '').trim().toLowerCase();
      let merged: Partial<DentalOrder> = { ...orderData };
      if (clinicOrMaterialChanged) {
        const lookedUp = getUnitPriceForMaterial(material || '', pricesForOrderClinic(clinicName || ''));
        if (lookedUp > 0) {
          merged = {
            ...merged,
            unitPrice: lookedUp,
            totalAmount:
              orderData.totalAmount !== undefined && Number(orderData.totalAmount) > 0
                ? orderData.totalAmount
                : (orderData.teethCount ?? editingOrder.teethCount ?? 1) * lookedUp,
          };
        }
      }
      const updated = {
        ...editingOrder,
        ...merged,
      } as DentalOrder;
      if (updated.orderDate !== editingOrder.orderDate) {
        updated.monthYear = extractMonthYear(updated.orderDate);
      }
      const patch = changedFields(editingOrder, updated);
      const current = orders.find((order) => order.id === updated.id);
      if (!current) {
        throw new Error('Đơn hàng này đã bị xóa.');
      }
      if (Object.keys(patch).length) {
        await writeAwaited(saveWorkspaceRecord('orders', updated.id, patch, ownerId));
      }
      const newList = updateOrder({ ...current, ...patch }, orders);
      setOrders(newList);
      setEditingOrder(null);
      return;
    }

    const priced = applyCatalogPricesToOrderData(
      orderData,
      pricesForOrderClinic(orderData.clinicName || '')
    );
    const stableId =
      (orderData.id && /^[a-zA-Z0-9_-]{1,128}$/.test(orderData.id) && orderData.id) ||
      newStableId('order');
    const { newOrder } = createOrder(
      { ...priced, id: stableId },
      orders,
      pricesForOrderClinic(orderData.clinicName || ''),
      { persistLocal: false }
    );
    await writeAwaited(saveWorkspaceRecord('orders', newOrder.id, newOrder, ownerId, true));
    setOrders((current) => (current.some(({ id }) => id === newOrder.id) ? current : [newOrder, ...current]));
    setCreatedOrder({ id: newOrder.id, monthYear: newOrder.monthYear });
    setWarrantyModalOrder(newOrder);
    setEditingOrder(null);
  };

  const handleQuickAddOrder = async (data: Partial<DentalOrder>) => {
    if (isReadOnly) throw new Error('Tài khoản chỉ có quyền xem.');
    const priced = applyCatalogPricesToOrderData(
      data,
      pricesForOrderClinic(data.clinicName || '')
    );
    const stableId =
      (data.id && /^[a-zA-Z0-9_-]{1,128}$/.test(data.id) && data.id) || newStableId('order');
    const { newOrder } = createOrder(
      { ...priced, id: stableId },
      orders,
      pricesForOrderClinic(data.clinicName || ''),
      { persistLocal: false }
    );
    await writeAwaited(saveWorkspaceRecord('orders', newOrder.id, newOrder, ownerId, true));
    setOrders((current) => (current.some(({ id }) => id === newOrder.id) ? current : [newOrder, ...current]));
    setCreatedOrder({ id: newOrder.id, monthYear: newOrder.monthYear });
    return newOrder;
  };

  const handleUpdateOrderDirect = async (updated: DentalOrder) => {
    if (isReadOnly) throw new Error('Tài khoản chỉ có quyền xem.');
    const current = orders.find((order) => order.id === updated.id);
    if (!current) throw new Error('Đơn hàng này đã bị xóa.');
    const patch = changedFields(current, updated);
    if (!Object.keys(patch).length) return;
    await writeAwaited(saveWorkspaceRecord('orders', updated.id, patch, ownerId));
    setOrders(updateOrder({ ...current, ...patch }, orders));
  };


  const handleDuplicateOrder = async (source: DentalOrder) => {
    if (isReadOnly) throw new Error('Tài khoản chỉ có quyền xem.');
    if (duplicateBusyRef.current.has(source.id)) return;
    duplicateBusyRef.current.add(source.id);
    let stableId = duplicateOpsRef.current.get(source.id);
    if (!stableId) {
      stableId = newStableId('order');
      duplicateOpsRef.current.set(source.id, stableId);
    }
    try {
      const data = buildOrderDuplicateInput(source, { id: stableId });
      const { newOrder } = createOrder(
        { ...data, id: stableId },
        orders,
        pricesForOrderClinic(data.clinicName || ''),
        { persistLocal: false }
      );
      const toSave: DentalOrder = {
        ...newOrder,
        shade: data.shade,
        technician: data.technician,
        status: '',
        paymentStatus: 'unpaid',
        totalAmount: source.totalAmount ?? newOrder.totalAmount,
        unitPrice: source.unitPrice ?? newOrder.unitPrice,
      };
      delete (toSave as { shippingFee?: number }).shippingFee;
      await writeAwaited(saveWorkspaceRecord('orders', toSave.id, toSave, ownerId, true));
      setOrders((current) => (current.some(({ id }) => id === toSave.id) ? current : [toSave, ...current]));
      setCreatedOrder({ id: toSave.id, monthYear: toSave.monthYear });
      duplicateOpsRef.current.delete(source.id);
      notify({
        tone: 'success',
        title: 'Đã nhân đôi đơn',
        message: `${toSave.warrantyCode} — ${toSave.patientName}`,
      });
    } catch (error) {
      const message = formatSaveError(error, 'Chưa nhân đôi được đơn. Kiểm tra mạng rồi thử lại.');
      notify({
        tone: 'error',
        title: 'Nhân đôi thất bại',
        message,
        persist: true,
        actionLabel: 'Thử lại',
        onAction: () => { void handleDuplicateOrder(source); },
      });
      throw new Error(message);
    } finally {
      duplicateBusyRef.current.delete(source.id);
    }
  };

  const handleDeleteOrder = (id: string) => {
    if (isReadOnly) return;
    const newList = deleteOrder(id, orders);
    setOrders(newList);
    write(deleteWorkspaceRecord('orders', id, ownerId));
  };

  const handleOpenNewOrder = (presetTeeth?: string) => {
    if (isReadOnly) return;
    setEditingOrder(presetTeeth ? ({ teeth: presetTeeth } as any) : null);
    setIsFormOpen(true);
  };

  const handleEditOrder = (order: DentalOrder) => {
    if (isReadOnly) return;
    setEditingOrder(order);
    setIsFormOpen(true);
  };

  // Debt Payment CRUD
  const handleAddDebtPayment = (
    paymentData: Omit<DebtPaymentRecord, 'id' | 'createdAt'>
  ) => {
    if (isReadOnly) return;
    const newPayment: DebtPaymentRecord = {
      ...paymentData,
      id: `pay_${Date.now()}`,
      createdAt: Date.now(),
    };
    const nextPayments = [newPayment, ...debtPayments];
    setDebtPayments(nextPayments);
    saveDebtPayments(nextPayments);


    const newCf: CashflowTransaction = {
      id: `cf_inc_${newPayment.id}`,
      type: 'income',
      category: 'Thu công nợ nha khoa',
      title: `Thu công nợ răng sứ - ${newPayment.clinicName} (Kỳ ${newPayment.monthYear})`,
      amount: newPayment.amount,
      date: newPayment.paymentDate,
      monthYear: newPayment.monthYear,
      clinicName: newPayment.clinicName,
      spenderName: '',
      paymentMethod: newPayment.method,
      notes: newPayment.notes,
      createdAt: Date.now(),
    };
    const nextCf = [newCf, ...cashflows];
    setCashflows(nextCf);
    saveCashflows(nextCf);
    write(commitWorkspaceChanges(ownerId, [
      { collection: 'debtPayments', id: newPayment.id, data: newPayment, isNew: true },
      { collection: 'cashflows', id: newCf.id, data: newCf, isNew: true },
    ]));

  };

  const handleDeleteDebtPayment = (id: string) => {
    if (isReadOnly) return;
    const next = debtPayments.filter((p) => p.id !== id);
    setDebtPayments(next);
    saveDebtPayments(next);
    const incomeId = 'cf_inc_' + id;
    setCashflows((items) => items.filter((item) => item.id !== incomeId));
    write(commitWorkspaceChanges(ownerId, [
      { collection: 'debtPayments', id },
      { collection: 'cashflows', id: incomeId },
    ]));

  };

  // Cashflow CRUD
  const handleAddCashflow = async (
    txData: Omit<CashflowTransaction, 'id' | 'createdAt'> & { id?: string }
  ) => {
    if (isReadOnly) throw new Error('Tài khoản chỉ có quyền xem.');
    const id =
      (txData.id && /^[a-zA-Z0-9_-]{1,128}$/.test(txData.id) && txData.id) ||
      newStableId('cf');
    const newTx: CashflowTransaction = {
      ...txData,
      clinicName: txData.clinicName || '',
      spenderName: txData.type === 'expense' ? (txData.spenderName || '').trim() : '',
      notes: txData.notes || '',
      id,
      createdAt: Date.now(),
    };
    await writeAwaited(saveWorkspaceRecord('cashflows', newTx.id, newTx, ownerId, true));
    const next = [newTx, ...cashflows.filter((row) => row.id !== newTx.id)];
    setCashflows(next);
    saveCashflows(next);
    return newTx;
  };

  const handleUpdateCashflow = async (
    id: string,
    txData: Omit<CashflowTransaction, 'id' | 'createdAt'>
  ) => {
    if (isReadOnly) throw new Error('Tài khoản chỉ có quyền xem.');
    const existing = cashflows.find((t) => t.id === id);
    if (!existing) throw new Error('Phiếu thu/chi này đã bị xóa.');
    const updated: CashflowTransaction = {
      ...existing,
      ...txData,
      clinicName: txData.clinicName || '',
      spenderName: txData.type === 'expense' ? (txData.spenderName || '').trim() : '',
      notes: txData.notes || '',
    };
    await writeAwaited(saveWorkspaceRecord('cashflows', id, updated, ownerId, false));
    const next = cashflows.map((t) => (t.id === id ? updated : t));
    setCashflows(next);
    saveCashflows(next);
  };

  const handleDeleteCashflow = (id: string) => {
    if (isReadOnly) return;
    const next = cashflows.filter((t) => t.id !== id);
    setCashflows(next);
    saveCashflows(next);
    write(deleteWorkspaceRecord('cashflows', id, ownerId));

  };

  const handleAddProfitExpense = async ({ monthYear, kind, title, amount }: ProfitExpenseInput) => {
    if (profile.role !== 'admin') throw new Error('Chỉ quản trị viên được thêm chi phí.');
    const category = PROFIT_EXPENSE_CATEGORIES[kind];
    const cleanTitle = title.trim();
    if (!category || debtMonthValue(monthYear) === null || !cleanTitle || cleanTitle.length > 300 ||
        !Number.isSafeInteger(amount) || amount <= 0) {
      throw new Error('Nhập nội dung và số tiền hợp lệ cho kỳ đã chọn.');
    }
    const id = `cf_profit_${crypto.randomUUID()}`;
    const transaction: CashflowTransaction = {
      id, type: 'expense', category, title: cleanTitle, amount, monthYear,
      date: '', clinicName: '', spenderName: '', paymentMethod: '', notes: '', createdAt: Date.now(),
    };
    await saveWorkspaceRecord('cashflows', id, transaction, ownerId, true);
  };

  const handleDeleteProfitExpense = async (id: string) => {
    if (profile.role !== 'admin' || !cashflows.some((row) => row.id === id &&
      (isManualProfitExpense(row) || (row.type === 'expense' && row.category === PROFIT_EXPENSE_CATEGORIES.extra)))) {
      throw new Error('Không tìm thấy khoản chi phí khác.');
    }
    await deleteWorkspaceRecord('cashflows', id, ownerId);
  };

  const handleUpdateProfitExpense = async ({ id, title, amount }: { id: string; title: string; amount: number }) => {
    const existing = cashflows.find((row) => row.id === id && row.type === 'expense' && row.category === PROFIT_EXPENSE_CATEGORIES.extra);
    if (profile.role !== 'admin' || !existing) throw new Error('Không tìm thấy khoản chi phí khác.');
    const cleanTitle = title.trim();
    if (!cleanTitle || cleanTitle.length > 300 || !Number.isSafeInteger(amount) || amount <= 0) {
      throw new Error('Nhập nội dung và số tiền nguyên lớn hơn 0.');
    }
    await saveWorkspaceRecord('cashflows', id, { title: cleanTitle, amount }, ownerId);
  };

  const handleUpdateProfitFixedExpense = async (input: ProfitFixedExpenseInput) => {
    if (profile.role !== 'admin') throw new Error('Chỉ quản trị viên được chỉnh sửa chi phí.');
    await saveProfitFixedCost(ownerId, input);
  };

  // Delivery CRUD
  const handleAddDelivery = (
    delivData: Omit<DeliveryRecord, 'id' | 'createdAt'>
  ) => {
    if (isReadOnly) return;
    const newDeliv: DeliveryRecord = {
      ...delivData,
      id: `deliv_${Date.now()}`,
      createdAt: Date.now(),
    };
    const next = [newDeliv, ...deliveries];
    setDeliveries(next);
    saveDeliveries(next);
    write(saveWorkspaceRecord('deliveries', newDeliv.id, newDeliv, ownerId, true));

  };

  const handleUpdateDelivery = async (id: string, changes: Partial<DeliveryRecord>) => {
    if (isReadOnly) return;
    await saveWorkspaceRecord('deliveries', id, changes, ownerId);
    setDeliveries((current) => current.map((record) =>
      record.id === id ? { ...record, ...changes } : record
    ));
  };

  const handleDeleteDelivery = (id: string) => {
    if (isReadOnly) return;
    const next = deliveries.filter((d) => d.id !== id);
    setDeliveries(next);
    saveDeliveries(next);
    write(deleteWorkspaceRecord('deliveries', id, ownerId));

  };

  // Settings: Material Price Update (upsert + delete removed rows)
  const handleUpdateMaterialPrices = (
    newPrices: MaterialPriceConfig[],
    applyToExistingOrders: boolean
  ) => {
    if (isReadOnly) return;
    setMaterialPrices(newPrices);
    saveMaterialPrices(newPrices);
    const changes: WorkspaceChange[] = newPrices.map((price) => ({
      collection: 'materialPrices' as const, id: price.id, data: price,
      isNew: !materialPrices.some((old) => old.id === price.id),
    }));
    for (const old of materialPrices) {
      if (!newPrices.some((price) => price.id === old.id)) {
        changes.push({ collection: 'materialPrices', id: old.id });
      }
    }

    if (applyToExistingOrders) {
      const recalculated = orders.map((o) => {
        const catalog = resolveMaterialPricesForClinic(o.clinicName, newPrices, clinicMaterialPrices);
        const uPrice = getUnitPriceForMaterial(o.material, catalog);
        return {
          ...o,
          unitPrice: uPrice,
          totalAmount: (o.teethCount || 1) * uPrice,
        };
      });
      setOrders(recalculated);
      saveOrders(recalculated);
      changes.push(...recalculated.map(({ id, unitPrice, totalAmount }) => ({
        collection: 'orders' as const, id, data: { unitPrice, totalAmount },
      })));
    }
    write(commitWorkspaceChanges(ownerId, changes));
  };

  const handleUpdateClinicMaterialPrices = (
    clinicName: string,
    nextPrices: MaterialPriceConfig[],
    applyToExistingOrders: boolean
  ) => {
    if (isReadOnly) return;
    const partner = buildClinicPartnerIndex(clinicPartners).get(clinicMaterialPriceKey(clinicName));
    const clinicId = clinicIdForPartner(partner, clinicName);
    const nextRows = attachClinicMetaToPrices(clinicName, clinicId, nextPrices);
    const key = clinicMaterialPriceKey(clinicName);
    const previous = clinicMaterialPrices.filter((row) => row.clinicKey === key);
    const retained = clinicMaterialPrices.filter((row) => row.clinicKey !== key);
    setClinicMaterialPrices([...retained, ...nextRows]);

    const changes: WorkspaceChange[] = nextRows.map((row) => ({
      collection: 'clinicMaterialPrices' as const,
      id: row.id,
      data: row,
      isNew: !previous.some((old) => old.id === row.id),
    }));
    for (const old of previous) {
      if (!nextRows.some((row) => row.id === old.id)) {
        changes.push({ collection: 'clinicMaterialPrices', id: old.id });
      }
    }

    if (applyToExistingOrders) {
      const catalog = materialConfigsFromClinicRows(nextRows);
      const recalculated = orders.map((o) => {
        if (clinicMaterialPriceKey(o.clinicName) !== key) return o;
        const uPrice = getUnitPriceForMaterial(o.material, catalog);
        return {
          ...o,
          unitPrice: uPrice,
          totalAmount: (o.teethCount || 1) * uPrice,
        };
      });
      setOrders(recalculated);
      saveOrders(recalculated);
      changes.push(...recalculated
        .filter((o) => clinicMaterialPriceKey(o.clinicName) === key)
        .map(({ id, unitPrice, totalAmount }) => ({
          collection: 'orders' as const, id, data: { unitPrice, totalAmount },
        })));
    }
    write(commitWorkspaceChanges(ownerId, changes));
  };

  const handleDeleteClinicMaterialPrices = (clinicName: string) => {
    if (isReadOnly) return;
    const key = clinicMaterialPriceKey(clinicName);
    const removed = clinicMaterialPrices.filter((row) => row.clinicKey === key);
    if (removed.length === 0) return;
    setClinicMaterialPrices(clinicMaterialPrices.filter((row) => row.clinicKey !== key));
    write(commitWorkspaceChanges(
      ownerId,
      removed.map((row) => ({ collection: 'clinicMaterialPrices' as const, id: row.id }))
    ));
  };

  const handleUpdateLabProfile = (profile: LabProfileConfig) => {
    if (isReadOnly) return;
    setLabProfile(profile);
    saveLabProfile(profile);
    write(saveWorkspaceRecord('settings', 'profile_' + ownerId, profile, ownerId));

  };

  const handleUpdateClinicDebts = (nextDebts: ClinicDebtRecord[]) => {
    if (isReadOnly) return;
    setClinicDebts(nextDebts);
    saveClinicDebts(nextDebts);
    write(commitWorkspaceChanges(ownerId, nextDebts
      .filter((debt) => JSON.stringify(debt) !== JSON.stringify(clinicDebts.find((old) => old.id === debt.id)))
      .map((debt) => ({ collection: 'clinicDebts', id: debt.id, data: debt, isNew: !clinicDebts.some((old) => old.id === debt.id) }))));
  };

  const handleResetData = () => {
    setSyncError('');
    setRefresh((value) => value + 1);
  };

  useEffect(() => {
    if (!syncError) return;
    notify({
      tone: 'error',
      title: 'Không đồng bộ được',
      message: syncError,
      actionLabel: 'Tải lại dữ liệu',
      onAction: handleResetData,
      persist: true,
      id: `sync:${syncError.slice(0, 160)}`,
    });
  }, [syncError, notify]);

  const handleOpenInvoicePdf = (
    targetOrders: DentalOrder[],
    clinicName: string,
    monthYear: string
  ) => {
    const invoiceOrders = sortOrdersForInvoicePdf(targetOrders);
    const effectiveMonth = monthYear && monthYear !== 'ALL' ? monthYear : '';
    const matchClinic = (name: string) =>
      !clinicName || normalizeClinicName(name) === normalizeClinicName(clinicName);
    const monthValue = (month: string) => {
      const [m, y] = month.split('/').map(Number);
      return y * 12 + m;
    };

    let paidAmount = 0;
    let previousMonthDebt = 0;
    let additionalCharges = 0;
    let discountAmount = 0;
    let openingAdjustment = 0;
    let orderSubtotal: number | undefined;
    if (effectiveMonth) {
      const rows = calculateDebtRows(orders, clinicDebts, debtPayments, effectiveMonth, clinicDiscountRates)
        .filter((row) => matchClinic(row.clinicName));
      previousMonthDebt = rows.reduce((sum, row) => sum + row.oldDebt, 0);
      paidAmount = rows.reduce((sum, row) => sum + row.paidAmount, 0);
      discountAmount = rows.reduce((sum, row) => sum + row.discountAmount, 0);
      openingAdjustment = rows.reduce((sum, row) => sum + row.openingAdjustment, 0);
      additionalCharges = rows.reduce((sum, row) => sum + (row.openingSnapshot ? 0 : row.manualCurrentDebt), 0);
      if (effectiveMonth === DEBT_START_MONTH && clinicDebts.some((row) => row.openingSnapshot)) {
        orderSubtotal = rows.reduce((sum, row) => sum + row.currentMonthDebt, 0);
      }
    } else {
      // All-month invoices already include the order history. Count each month's
      // actual payments and manual charges once, without adding carried balances.
      const months = new Set([
        ...orders.map((row) => row.monthYear),
        ...clinicDebts.map((row) => row.monthYear),
        ...debtPayments.map((row) => row.monthYear),
      ]);
      for (const month of months) {
        if (!/^\d{2}\/\d{4}$/.test(month) || monthValue(month) < monthValue(DEBT_START_MONTH)) continue;
        const rows = calculateDebtRows(orders, clinicDebts, debtPayments, month, clinicDiscountRates)
          .filter((row) => matchClinic(row.clinicName));
        paidAmount += rows.reduce((sum, row) => sum + row.paidAmount - row.carriedCredit, 0);
        discountAmount += rows.reduce((sum, row) => sum + row.discountAmount, 0);
        openingAdjustment += rows.reduce((sum, row) => sum + row.openingAdjustment, 0);
        additionalCharges += rows.reduce((sum, row) => sum + (row.openingSnapshot ? 0 : row.manualCurrentDebt), 0);
        if (month === DEBT_START_MONTH && clinicDebts.some((row) => row.openingSnapshot)) {
          previousMonthDebt = rows.reduce((sum, row) => sum + row.oldDebt, 0);
          orderSubtotal = targetOrders
            .filter((order) => order.monthYear !== DEBT_START_MONTH)
            .reduce((sum, order) => sum + order.totalAmount, 0)
            + rows.reduce((sum, row) => sum + row.currentMonthDebt, 0);
        }
      }
    }

    const shippingFeeTotal = deliveries
      .filter((delivery) =>
        delivery.payer === 'clinic' &&
        matchClinic(delivery.clinicName || '') &&
        (!effectiveMonth || delivery.monthYear === effectiveMonth)
      )
      .reduce((sum, delivery) => sum + delivery.shippingFee, 0);

    setInvoiceModalData({
      isOpen: true,
      orders: invoiceOrders,
      clinicName,
      monthYear: effectiveMonth,
      paidAmount,
      shippingFeeTotal,
      previousMonthDebt,
      additionalCharges,
      discountAmount,
      openingAdjustment,
      orderSubtotal,
      previousMonthLabel: effectiveMonth ? getPreviousMonthYear(effectiveMonth) : '',
    });
  };

  if (isDemoDashboardLocation()) {
    return (
      <div className="min-h-screen text-slate-900 dark:text-slate-100 transition-colors">
        {loading ? (
          <div className="grid min-h-screen place-items-center">
            <div className="flex flex-col items-center gap-2">
              <Loader2 className="w-7 h-7 animate-spin text-blue-600" />
              <p className="text-xs font-medium text-slate-500">Đang tải dữ liệu...</p>
            </div>
          </div>
        ) : (
          <DemoDashboardPage
            sources={{
              orders,
              clinicDebts,
              discountRates: clinicDiscountRates,
              cashflows,
              deliveries,
              payrolls,
              commissions,
              users,
              fixedExpenses: profitFixedExpenses,
              debtPayments,
            }}
            isAdmin={profile.role === 'admin'}
            isDark={isDark}
            userName={profile.displayName || profile.email}
            onToggleTheme={() => setIsDark(!isDark)}
            onSignOut={() => { void signOut(auth); }}
          />
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col text-slate-900 dark:text-slate-100 transition-colors">
      {/* Top 2026 Spatial Dock Header */}
      <Header
        activeTab={activeTab}
        isAdmin={profile.role === 'admin'}
        readOnly={isReadOnly}
        userName={profile.displayName || profile.email}
        onSignOut={() => { void signOut(auth); }}
        settingsSubTab={settingsSubTab}
        onTabChange={handleTabChange}
        onNewOrder={() => handleOpenNewOrder()}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        isDark={isDark}
        onToggleTheme={() => setIsDark(!isDark)}
      />


      {(pendingWrites > 0 || loading) && (
        <div className="app-save-status pointer-events-none fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-3 z-[70] sm:left-4" role="status">
          <p className="pointer-events-auto inline-flex items-center rounded-[10px] border border-slate-200/90 bg-white/95 px-3 py-2 text-xs font-medium text-slate-600 shadow-[0_8px_24px_-12px_rgba(15,23,42,0.35)] dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-300">
            {pendingWrites > 0 ? 'Đang lưu thay đổi…' : 'Đang kết nối dữ liệu…'}
          </p>
        </div>
      )}

      {/* Full-Width Workspace */}
      <main className="flex-1 w-full px-3 sm:px-5 lg:px-6 py-4">
        {loading ? (
          <div className="min-h-[60vh] flex flex-col items-center justify-center space-y-2">
            <Loader2 className="w-7 h-7 text-teal-500 animate-spin" />
            <p className="text-xs font-medium text-slate-500">Đang tải dữ liệu...</p>
          </div>
        ) : (
          <>
            {activeTab === 'dashboard' && (
              <DashboardView
                orders={orders}
                cashflows={cashflows}
                deliveries={deliveries}
                onNavigateToOrders={() => setActiveTab('orders')}
                onNavigateToRevenue={(m, c) => {
                  if (m && m !== 'ALL') {
                    setSelectedPeriod(m);
                    setRevenueOpenAllMonths(false);
                  } else if (m === 'ALL') {
                    setRevenueOpenAllMonths(true);
                  }
                  if (c !== undefined) setRevenueClinicFilter(c);
                  setActiveTab('revenue');
                }}
                onNavigateToDebt={() => setActiveTab('debt')}
                onViewOrder={(order) => setWarrantyModalOrder(order)}
                onPrintTicket={(order) => setTicketModalOrder(order)}
                onExportInvoicePdf={(ords, clinic, month) =>
                  handleOpenInvoicePdf(ords, clinic, month)
                }
                onNewOrder={() => handleOpenNewOrder()}
              />
            )}

            {activeTab === 'revenue' && (
              <RevenueView
                orders={orders}
                readOnly={isReadOnly}
                initialMonth={revenueOpenAllMonths ? 'ALL' : undefined}
                initialClinic={revenueClinicFilter}
                onUpdateOrder={handleUpdateOrderDirect}
                onExportInvoicePdf={(ords, clinic, month) =>
                  handleOpenInvoicePdf(ords, clinic, month)
                }
                onViewWarranty={(order) => setWarrantyModalOrder(order)}
              />
            )}

            {activeTab === 'orders' && (
              <OrderListView
                orders={orders}
                createdOrder={createdOrder}
                readOnly={isReadOnly}
                clinicNames={clinicNames}
                clinicPartners={clinicPartners}
                materialPrices={materialPrices}
                clinicMaterialPrices={clinicMaterialPrices}
                onViewWarranty={(order) => setWarrantyModalOrder(order)}
                onPrintTicket={(order) => setTicketModalOrder(order)}
                onEditOrder={handleEditOrder}
                onUpdateOrder={handleUpdateOrderDirect}
                onDeleteOrder={handleDeleteOrder}
                onDuplicateOrder={handleDuplicateOrder}
                onNewOrder={() => handleOpenNewOrder()}
                onQuickAdd={handleQuickAddOrder}
                onExportInvoicePdf={(ords, clinic, month) =>
                  handleOpenInvoicePdf(ords, clinic, month)
                }
              />
            )}

            {activeTab === 'debt' && (
              <DebtManagementView
                orders={orders}
                readOnly={isReadOnly}
                clinicDebts={clinicDebts}
                payments={debtPayments}
                discountRates={clinicDiscountRates}
                onUpdateClinicDebts={handleUpdateClinicDebts}
                onAddPayment={handleAddDebtPayment}
                onDeletePayment={handleDeleteDebtPayment}
                onExportStatementPdf={(ords, clinic, month) =>
                  handleOpenInvoicePdf(ords, clinic, month)
                }
              />
            )}

            {activeTab === 'cashflow' && (
              <CashflowView
                transactions={cashflows}
                readOnly={isReadOnly}
                availableMonths={availableMonths}
                onAddTransaction={handleAddCashflow}
                onUpdateTransaction={handleUpdateCashflow}
                onDeleteTransaction={handleDeleteCashflow}
              />
            )}

            {activeTab === 'delivery' && (
              <DeliveryManagementView
                deliveries={deliveries}
                readOnly={isReadOnly}
                partnerClinics={clinicOptions}
                orders={orders}
                availableMonths={availableMonths}
                onAddDelivery={handleAddDelivery}
                onUpdateDelivery={handleUpdateDelivery}
                onDeleteDelivery={handleDeleteDelivery}
              />
            )}

            {activeTab === 'profit' && profile.role === 'admin' && (
              <ProfitView
                sources={{ orders, clinicDebts, discountRates: clinicDiscountRates, cashflows, deliveries, payrolls, commissions, users, fixedExpenses: profitFixedExpenses, debtPayments }}
                labProfile={labProfile}
                loading={payrollsLoading || commissionsLoading || usersLoading || profitCostsLoading}
                loadError={payrollsError || commissionsError || usersError || profitCostsError}
                onAddExpense={handleAddProfitExpense}
                onDeleteExtra={handleDeleteProfitExpense}
                onUpdateExpense={handleUpdateProfitExpense}
                onUpdateFixedExpense={handleUpdateProfitFixedExpense}
                onOpenDelivery={(month) => {
                  if (month && month !== 'ALL') setSelectedPeriod(month);
                  setActiveTab('delivery');
                }}
              />
            )}

            {activeTab === 'payroll' && profile.role === 'admin' && (
              <PayrollView
                records={payrolls}
                users={users}
                commissions={commissions}
                orders={orders}
                availableMonths={availableMonths}
                loading={payrollsLoading}
                loadError={payrollsError}
                onSave={(input, existingId) => savePayrollRecord(ownerId, input, existingId)}
                onDelete={(id) => deletePayrollRecord(id, ownerId)}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                initialSubTab={settingsSubTab}
                readOnly={isReadOnly}
                onSubTabChange={setSettingsSubTab}
                payroll={profile.role === 'admin' ? {
                  records: payrolls,
                  users,
                  commissions,
                  orders,
                  availableMonths,
                  loading: payrollsLoading,
                  loadError: payrollsError,
                  onSave: (input, existingId) => savePayrollRecord(ownerId, input, existingId),
                  onDelete: (id) => deletePayrollRecord(id, ownerId),
                } : undefined}
                commissions={profile.role === 'admin' ? {
                  records: commissions,
                  sales: users,
                  clinicNames,
                  orders,
                  loading: commissionsLoading,
                  loadError: commissionsError,
                  onSave: (input, id) => saveCommission(ownerId, input, id),
                  onBulkSave: (saleId, names, rate) => saveCommissions(ownerId, saleId, names, rate),
                  onDelete: (id) => deleteCommission(id),
                  onDeleteMany: (ids) => deleteCommissions(ids),
                } : undefined}
                userManagement={profile.role === 'admin' ? {
                  users,
                  currentUserId: profile.uid,
                  onCreate: async (input) => {
                    try { await createAccount(profile, input); }
                    catch (error) { throw new Error(accountError(error)); }
                  },
                  onUpdate: async (uid, changes) => {
                    try { await updateAccount(uid, changes); }
                    catch (error) { throw new Error(accountError(error)); }
                  },
                } : undefined}
                changeHistory={profile.role === 'admin' ? { ownerId } : undefined}
                clinicPartners={clinicPartners}
                onAddClinicPartner={addClinicPartner}
                onUpdateClinicPartner={updateClinicPartner}
                onDeleteClinicPartner={deleteClinicPartner}
                orders={orders}
                materialPrices={materialPrices}
                clinicMaterialPrices={clinicMaterialPrices}
                labProfile={labProfile}
                warrantyLookupCode={warrantyLookupCode}
                onUpdateMaterialPrices={handleUpdateMaterialPrices}
                onUpdateClinicMaterialPrices={handleUpdateClinicMaterialPrices}
                onDeleteClinicMaterialPrices={handleDeleteClinicMaterialPrices}
                onUpdateLabProfile={handleUpdateLabProfile}
                onSelectClinicForRevenue={(clinicName, monthYear) => {
                  setRevenueClinicFilter(clinicName);
                  if (monthYear && monthYear !== 'ALL') {
                    setSelectedPeriod(monthYear);
                    setRevenueOpenAllMonths(false);
                  } else {
                    setRevenueOpenAllMonths(true);
                  }
                  setActiveTab('revenue');
                }}
                onExportClinicInvoice={(clinicOrders, clinicName, monthYear) =>
                  handleOpenInvoicePdf(clinicOrders, clinicName, monthYear || '')
                }
                onStartOrderWithTeeth={(teethText) => handleOpenNewOrder(teethText)}
                onViewFullCertificate={(order) => setWarrantyModalOrder(order)}
                onResetAllData={handleResetData}
              />
            )}
          </>
        )}
      </main>

      {/* Modals */}
      <CommandPaletteModal
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        orders={orders}
        onViewWarranty={(order) => setWarrantyModalOrder(order)}
        onPrintTicket={(order) => setTicketModalOrder(order)}
        onExportInvoicePdf={(ords, clinic, month) =>
          handleOpenInvoicePdf(ords, clinic, month)
        }
        onSelectClinicRevenue={(clinicName) => {
          setRevenueClinicFilter(clinicName);
          setRevenueOpenAllMonths(true);
          setActiveTab('revenue');
        }}
      />

      <WarrantyCardModal
        order={warrantyModalOrder}
        onClose={() => setWarrantyModalOrder(null)}
      />

      <LabTicketModal
        order={ticketModalOrder}
        onClose={() => setTicketModalOrder(null)}
      />

      <OrderFormModal
        isOpen={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setEditingOrder(null);
        }}
        onSave={handleSaveOrder}
        initialOrder={editingOrder}
        clinicOptions={clinicOptions}
        materialPrices={materialPrices}
        clinicMaterialPrices={clinicMaterialPrices}
      />

      <InvoicePdfModal
        isOpen={invoiceModalData.isOpen}
        onClose={() =>
          setInvoiceModalData((prev) => ({ ...prev, isOpen: false }))
        }
        orders={invoiceModalData.orders}
        clinicName={invoiceModalData.clinicName}
        monthYear={invoiceModalData.monthYear}
        paidAmount={invoiceModalData.paidAmount}
        shippingFeeTotal={invoiceModalData.shippingFeeTotal}
        previousMonthDebt={invoiceModalData.previousMonthDebt}
        additionalCharges={invoiceModalData.additionalCharges}
        discountAmount={invoiceModalData.discountAmount}
        openingAdjustment={invoiceModalData.openingAdjustment}
        orderSubtotal={invoiceModalData.orderSubtotal}
        previousMonthLabel={invoiceModalData.previousMonthLabel}
        labProfile={labProfile}
      />
    </div>
  );
}
