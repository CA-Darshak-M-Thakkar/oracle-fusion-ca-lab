import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ERPProvider, useERP } from './context/ERPContext';
import { LoginScreen } from './components/LoginScreen';
import { fetchServerMe, serverGateEnabled } from './config/serverGate';
import { TopHeader } from './components/TopHeader';
import { NavigatorDrawer } from './components/NavigatorDrawer';
import { HomeSpringboard } from './components/HomeSpringboard';
import { RequisitionsModule } from './components/p2p/RequisitionsModule';
import { PurchaseOrdersModule } from './components/p2p/PurchaseOrdersModule';
import { ReceiptsModule } from './components/p2p/ReceiptsModule';
import { PayablesModule } from './components/p2p/PayablesModule';
import { OrderManagementModule } from './components/o2c/OrderManagementModule';
import { InventoryShippingModule } from './components/o2c/InventoryShippingModule';
import { ReceivablesModule } from './components/o2c/ReceivablesModule';
import { BankReconciliationModule } from './components/o2c/BankReconciliationModule';
import { GeneralAccountingModule } from './components/gl/GeneralAccountingModule';
import { ScheduledProcessesModule } from './components/reports/ScheduledProcessesModule';
import { AuditModule } from './components/audit/AuditModule';
import { EBSClassicApp } from './components/ebs/EBSClassicApp';
import { OrientationModule } from './components/orientation/OrientationModule';
import { ProcessFlowMap } from './components/ProcessFlowMap';
import { GuideProvider } from './components/guide/GuideLayer';
import { AssistFeatures, AssistStyle, ASSIST_KEY, FEATURES_KEY, defaultFeatures, readAssist, readFeatures } from './guide/assist';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

const FONT_KEY = 'oracle_fusion_font';
const THEME_KEY = 'oracle_fusion_theme';

function applyPrefs(dark: boolean, font: string) {
  const root = document.documentElement;
  root.classList.toggle('dark-theme', dark);
  root.classList.toggle('light-theme', !dark);
  root.setAttribute('data-font', font);
  localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light');
  localStorage.setItem(FONT_KEY, font);
}

const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useERP();
  const ref = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState({ left: 12, top: 12 });

  useLayoutEffect(() => {
    if (toasts.length === 0) return;
    const place = () => {
      const node = ref.current;
      if (!node) return;
      const width = 320;
      const height = node.getBoundingClientRect().height || 96;
      const boxes = ['[data-testid="lesson-bar"]', '[data-testid="step-title"]', '[data-testid="step-plain"]', '[data-testid="search-screen-result"]', '[data-coach="global-search"]', '[data-testid="assist-layer"]', '[data-testid="guide-dock"]', '[data-testid="coach-do"]']
        .map((sel) => document.querySelector(sel)?.getBoundingClientRect())
        .filter((box): box is DOMRect => !!box && box.width > 2 && box.height > 2);
      const targetId = document.querySelector('[data-testid="assist-layer"]')?.getAttribute('data-target');
      const target = targetId ? document.querySelector(`[data-coach="${targetId}"]`)?.getBoundingClientRect() : null;
      if (target && target.width > 2) boxes.push(target);
      const hits = (left: number, top: number) => boxes.some((box) => left < box.right && left + width > box.left && top < box.bottom && top + height > box.top);
      const dock = document.querySelector('[data-testid="guide-dock"]')?.getBoundingClientRect();
      const lesson = document.querySelector('[data-testid="lesson-bar"]')?.getBoundingClientRect();
      const aboveDock = (dock?.top ?? window.innerHeight) - height - 12;
      const belowLesson = (lesson?.bottom ?? 72) + 8;
      const candidates = [
        { left: window.innerWidth - width - 12, top: aboveDock },
        { left: 12, top: aboveDock },
        { left: window.innerWidth - width - 12, top: belowLesson },
      ];
      const chosen = candidates.find((spot) => spot.top >= 8 && spot.top + height < window.innerHeight - 8 && !hits(spot.left, spot.top)) || candidates[0];
      chosen.top = Math.max(8, Math.min(chosen.top, window.innerHeight - height - 8));
      setSpot((prev) => (prev.left === chosen.left && prev.top === chosen.top ? prev : chosen));
    };
    place();
    const timer = window.setInterval(place, 400);
    window.addEventListener('resize', place);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', place);
    };
  }, [toasts]);

  if (toasts.length === 0) return null;
  return (
    <div ref={ref} data-testid="app-toast" className="pointer-events-none fixed z-[65] w-[320px] space-y-2" style={{ left: spot.left, top: spot.top }}>
      {toasts.map((t) => (
        <div key={t.id} className="flex items-start gap-2 rounded border border-slate-500 bg-slate-900 p-3 text-slate-50 shadow-lg">
          {t.type === 'success' && <CheckCircle2 className="mt-1 h-5 w-5 text-emerald-400" />}
          {t.type === 'warning' && <AlertTriangle className="mt-1 h-5 w-5 text-amber-300" />}
          {t.type === 'info' && <Info className="mt-1 h-5 w-5 text-sky-300" />}
          <div className="flex-1 text-base">
            <div className="font-semibold">{t.title}</div>
            <div className="mt-1 leading-snug">{t.message}</div>
          </div>
          <button type="button" className="pointer-events-auto" onClick={() => dismissToast(t.id)} aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
      ))}
    </div>
  );
};

const MainRouter: React.FC<{
  fontScale: string;
  onFont: (v: string) => void;
  dark: boolean;
  onToggleTheme: () => void;
  assist: AssistStyle;
  onAssist: (value: AssistStyle) => void;
  features: AssistFeatures;
  onFeatures: (value: AssistFeatures) => void;
  voiceNotice?: string;
}> = ({ fontScale, onFont, dark, onToggleTheme, assist, onAssist, features, onFeatures, voiceNotice }) => {
  const { isSignedIn, currentRoute } = useERP();
  const [navOpen, setNavOpen] = useState(false);
  const [uiMode, setUiMode] = useState<'fusion' | 'ebs'>('fusion');
  const [processMapOpen, setProcessMapOpen] = useState(false);

  useEffect(() => {
    const close = () => {
      setNavOpen(false);
      setProcessMapOpen(false);
    };
    window.addEventListener('fusion-close-overlays', close);
    const showFusion = () => setUiMode('fusion');
    window.addEventListener('fusion-show-fusion', showFusion);
    return () => {
      window.removeEventListener('fusion-close-overlays', close);
      window.removeEventListener('fusion-show-fusion', showFusion);
    };
  }, []);

  const { signIn, currentUser } = useERP();
  const [gateReady, setGateReady] = useState(!serverGateEnabled);
  useEffect(() => {
    if (!serverGateEnabled) return;
    fetchServerMe()
      .then((me) => {
        if (!me.signedIn || !me.email) {
          window.location.href = '/';
          return;
        }
        if (!isSignedIn || (currentUser.email || "").toLowerCase() !== me.email.toLowerCase()) {
          signIn({ name: me.name || me.email, email: me.email });
        }
        setGateReady(true);
      })
      .catch(() => setGateReady(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (serverGateEnabled && (!gateReady || !isSignedIn)) {
    return <div className="login-screen flex min-h-screen items-center justify-center text-2xl">Opening the lab…</div>;
  }

  if (!isSignedIn) {
    return (
      <>
        <LoginScreen fontScale={fontScale} onFont={onFont} dark={dark} onToggleTheme={onToggleTheme} assist={assist} onAssist={onAssist} features={features} onFeatures={onFeatures} voiceNotice={voiceNotice} />
        <ToastContainer />
      </>
    );
  }

  if (uiMode === 'ebs') {
    return (
      <>
        <EBSClassicApp onSwitchToFusion={() => setUiMode('fusion')} />
        <ToastContainer />
      </>
    );
  }

  const renderModule = () => {
    switch (currentRoute) {
      case 'orientation':
        return <OrientationModule />;
      case 'home':
        return <HomeSpringboard />;
      case 'purchase_requisitions':
      case 'create_noncatalog':
      case 'edit_requisition':
      case 'manage_requisitions':
        return <RequisitionsModule />;
      case 'purchase_orders':
      case 'process_requisitions':
      case 'edit_po':
      case 'manage_orders':
        return <PurchaseOrdersModule />;
      case 'my_receipts':
      case 'create_receipt':
        return <ReceiptsModule />;
      case 'payables_invoices':
      case 'create_ap_invoice':
      case 'payables_payments':
      case 'create_ap_payment':
        return <PayablesModule />;
      case 'order_management':
      case 'create_sales_order':
        return <OrderManagementModule />;
      case 'inventory_management':
      case 'pick_waves':
      case 'manage_shipments':
      case 'edit_shipment':
        return <InventoryShippingModule />;
      case 'receivables_billing':
      case 'review_ar_transaction':
      case 'accounts_receivable':
      case 'create_ar_receipt':
        return <ReceivablesModule />;
      case 'bank_reconciliation':
        return <BankReconciliationModule />;
      case 'general_accounting':
      case 'detail_balances':
      case 'journals':
        return <GeneralAccountingModule />;
      case 'scheduled_processes':
        return <ScheduledProcessesModule />;
      case 'audit_reports':
      case 'ca_audit_lab':
        return <AuditModule />;
      default:
        return <HomeSpringboard />;
    }
  };

  return (
    <div className="flex min-h-screen flex-col pb-24">
      <TopHeader
        onOpenNavigator={() => {
          setNavOpen(true);
          window.dispatchEvent(new CustomEvent('fusion-guide', { detail: 'navigator-opened' }));
        }}
        onSwitchToEBS={() => setUiMode('ebs')}
        processMapOpen={processMapOpen}
        onToggleProcessMap={() => setProcessMapOpen((open) => !open)}
        darkMode={dark}
        onToggleDarkMode={onToggleTheme}
      />
      <ProcessFlowMap open={processMapOpen} onClose={() => setProcessMapOpen(false)} />
      <NavigatorDrawer open={navOpen} onClose={() => setNavOpen(false)} />
      <main className="flex-1">{renderModule()}</main>
      <ToastContainer />
    </div>
  );
};

export function App() {
  const [dark, setDark] = useState(() => localStorage.getItem(THEME_KEY) !== 'light');
  const [fontScale, setFontScale] = useState(() => localStorage.getItem(FONT_KEY) || '125');
  const [assist, setAssist] = useState<AssistStyle>(() => readAssist());
  const [features, setFeatures] = useState<AssistFeatures>(() => readFeatures(readAssist()));
  const [voiceNotice, setVoiceNotice] = useState('');

  const onAssist = (style: AssistStyle) => {
    setAssist(style);
    if (style === 'all') {
      setFeatures((prev) => ({ ...defaultFeatures(style, prev), voice: prev.voice, voiceLang: prev.voiceLang }));
    }
  };

  useEffect(() => {
    localStorage.setItem(ASSIST_KEY, assist);
    localStorage.setItem(FEATURES_KEY, JSON.stringify(features));
  }, [assist, features]);

  useEffect(() => {
    applyPrefs(dark, fontScale);
  }, [dark, fontScale]);

  return (
    <ERPProvider>
      <GuideProvider
        fontScale={fontScale}
        onFont={setFontScale}
        dark={dark}
        onToggleTheme={() => setDark((v) => !v)}
        assist={assist}
        onAssist={onAssist}
        features={features}
        onFeatures={setFeatures}
        voiceNotice={voiceNotice}
        onVoiceNotice={setVoiceNotice}
      >
        <MainRouter
          fontScale={fontScale}
          onFont={setFontScale}
          dark={dark}
          onToggleTheme={() => setDark((v) => !v)}
          assist={assist}
          onAssist={onAssist}
          features={features}
          onFeatures={setFeatures}
          voiceNotice={voiceNotice}
        />
      </GuideProvider>
    </ERPProvider>
  );
}

export default App;
