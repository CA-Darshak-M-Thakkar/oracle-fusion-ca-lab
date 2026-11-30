import React, { useState, useRef, useEffect } from 'react';
import {
  Menu,
  Search,
  Home,
  Star,
  Flag,
  Bell,
  GraduationCap,
  RotateCcw,
  LogOut,
  Users,
  CheckCircle2,
  AlertTriangle,
  FolderDown,
  GitBranch,
  Moon,
  Sun,
} from 'lucide-react';
import { useERP } from '../context/ERPContext';
import { DEMO_USERS } from '../data/seedData';
import { searchLab } from '../data/globalSearch';
import { emitGuide } from '../guide/events';
import { StudentLabPackModal } from './StudentLabPackModal';

interface TopHeaderProps {
  onOpenNavigator: () => void;
  onSwitchToEBS?: () => void;
  processMapOpen?: boolean;
  onToggleProcessMap?: () => void;
  darkMode?: boolean;
  onToggleDarkMode?: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  onOpenNavigator,
  onSwitchToEBS,
  processMapOpen,
  onToggleProcessMap,
  darkMode,
  onToggleDarkMode,
}) => {
  const {
    currentUser,
    switchUser,
    signOut,
    navigate,
    favorites,
    notifications,
    markNotificationRead,
    teachingMode,
    setTeachingMode,
    resetDemoData,
    requisitions,
    purchaseOrders,
    receipts,
    apInvoices,
    apPayments,
    salesOrders,
    arTransactions,
    items,
    suppliers,
  } = useERP();

  const [searchQuery, setSearchQuery] = useState('');
  const [openDropdown, setOpenDropdown] = useState<'fav' | 'watch' | 'notif' | 'user' | null>(null);
  const [labPackOpen, setLabPackOpen] = useState(false);
  const headerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    document.addEventListener('mousedown', handleClick);
    let lastTitle = document.querySelector('[data-testid="step-title"]')?.textContent || '';
    const watch = window.setInterval(() => {
      const now = document.querySelector('[data-testid="step-title"]')?.textContent || '';
      if (now && now !== lastTitle) {
        lastTitle = now;
        setSearchQuery('');
      }
    }, 250);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      window.clearInterval(watch);
    };
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const searchData = {
    purchaseOrders,
    requisitions,
    salesOrders,
    receipts,
    apInvoices,
    apPayments,
    items,
    suppliers,
  };
  const searchResults = searchLab(searchQuery, searchData);

  const pendingApprovals = requisitions.filter((r) => r.status === 'Pending approval').length;
  const varianceInvoices = apInvoices.filter((i) => i.matchStatus !== 'Matched (3-Way)').length;
  const overdueAR = arTransactions.filter((t) => t.daysPastDue > 0 && t.balanceDue > 0).length;

  return (
    <header
      ref={headerRef}
      className="oracle-header-gradient relative flex h-auto min-h-[64px] max-w-full flex-wrap items-center justify-between gap-2 px-3 shadow-sm no-print"
    >
      {/* Left: Navigator + ORACLE wordmark */}
      <div className="flex items-center gap-3">
        <button
          data-coach="navigator-btn"
          onClick={onOpenNavigator}
          title="Navigator"
          className="p-1.5 rounded hover:bg-white/15 transition-colors flex items-center gap-2"
        >
          <Menu className="w-5 h-5" />
          <span className="font-bold tracking-[0.18em] text-[15px] select-none">ORACLE</span>
        </button>
      </div>

      {/* Center: Global Search */}
      <div className="relative mx-2 w-[min(100%,44rem)] max-w-full shrink-0">
        <div className="relative flex items-center">
          <Search className="w-4 h-4 text-[#5E6C7A] absolute left-2.5 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            data-coach="global-search"
            onChange={(e) => {
              const value = e.target.value;
              setSearchQuery(value);
              // Only complete the guided search step when the term actually finds something.
              if (searchLab(value, searchData).length > 0) {
                emitGuide('search-used');
              }
            }}
            placeholder="Search modules, PO#, Requisition#, Invoices, Reports..."
            className="search-input w-full h-[30px] pl-8 pr-3 rounded-[3px] text-[12.5px] focus:outline-none shadow-inner"
          />
        </div>

        {searchQuery.trim() && (
          <div
            data-testid="search-screen-result"
            className="search-screen-result relative z-40 mt-2 max-h-64 overflow-y-auto rounded-[4px] border border-[#D6DFE6] shadow-xl"
          >
            <div className="border-b border-[#E6ECF0] bg-[#F4F6F9] px-3 py-2 text-[12px] font-semibold">Search results</div>
            {searchResults.length === 0 ? (
              <div className="px-3 py-3 text-[12.5px] text-[#5E5852]">No matching Oracle Fusion tasks or records.</div>
            ) : (
              searchResults.map((res, idx) => (
                <button
                  key={`screen-${idx}`}
                  type="button"
                  onClick={() => {
                    navigate(res.route, res.id ?? null);
                    setSearchQuery('');
                  }}
                  className="flex w-full items-start justify-between gap-3 border-b border-[#F0F3F5] px-3 py-2 text-left last:border-0 hover:bg-[#EDF6FA]"
                >
                  <span className="search-result-line min-w-0 flex-1 whitespace-normal break-words text-[13px] font-medium leading-snug">{res.label}</span>
                  <span className="shrink-0 rounded bg-[#EFF3F7] px-2 py-0.5 text-[11px] text-[#312D2A]">{res.category}</span>
                </button>
              ))
            )}
          </div>
        )}

      </div>

      {/* Right: Utility Icons */}
      <div className="flex items-center gap-1.5">
        {onToggleProcessMap && (
          <button
            onClick={onToggleProcessMap}
            title="Visual Process Map with Arrow-Key Navigation (← →)"
            className={`px-2.5 py-1 rounded text-[11.5px] font-medium flex items-center gap-1 transition-colors mr-1 whitespace-nowrap shrink-0 ${
              processMapOpen
                ? 'bg-[#38BDF8] text-[#0F172A] font-semibold'
                : 'bg-white/15 text-white hover:bg-white/25'
            }`}
          >
            <GitBranch className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Process Map (← →)</span>
            <span className="lg:hidden">Map</span>
          </button>
        )}

        {onToggleDarkMode && (
          <button
            onClick={onToggleDarkMode}
            title={darkMode ? 'Switch to Light Theme' : 'Switch to Dark Theme (Projector Mode)'}
            className="p-1.5 rounded bg-white/15 hover:bg-white/25 text-white transition-colors shrink-0"
          >
            {darkMode ? <Sun className="w-4 h-4 text-[#FFE082]" /> : <Moon className="w-4 h-4" />}
          </button>
        )}

        {onSwitchToEBS && (
          <button
            onClick={onSwitchToEBS}
            title="Optional: older Oracle E-Business Suite R12 forms. The class labs are in Fusion."
            className="px-2.5 py-1 rounded text-[11.5px] font-medium flex items-center gap-1 bg-[#2D5F7E] border border-white/30 text-white hover:bg-[#1E445C] transition-colors mr-1 whitespace-nowrap shrink-0"
          >
            <span className="hidden md:inline">EBS R12 Classic UI</span>
            <span className="md:hidden">EBS UI</span>
          </button>
        )}
        <button
          onClick={() => setLabPackOpen(true)}
          title="Download Sample Files & Track Completed Lab Tasks"
          className="px-2.5 py-1 rounded text-[11.5px] font-medium flex items-center gap-1.5 bg-white/15 text-white hover:bg-white/25 transition-colors mr-1"
        >
          <FolderDown className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Lab Pack &amp; Files</span>
        </button>

        <button
          onClick={() => navigate('home')}
          title="Home"
          className="p-1.5 rounded hover:bg-white/15 transition-colors"
        >
          <Home className="w-4 h-4" />
        </button>

        {/* Favorites */}
        <div className="relative">
          <button
            onClick={() => setOpenDropdown(openDropdown === 'fav' ? null : 'fav')}
            title="Favorites"
            className="p-1.5 rounded hover:bg-white/15 transition-colors"
          >
            <Star className="w-4 h-4" />
          </button>
          {openDropdown === 'fav' && (
            <div className="absolute right-0 top-9 w-64 bg-white text-[#161513] border border-[#D6DFE6] rounded shadow-xl z-50 py-1">
              <div className="px-3 py-1.5 text-[11px] font-semibold uppercase text-[#5E6C7A] border-b border-[#E6ECF0]">
                Favorites
              </div>
              {favorites.map((fav) => (
                <button
                  key={fav.route}
                  onClick={() => {
                    navigate(fav.route);
                    setOpenDropdown(null);
                  }}
                  className="w-full text-left px-3 py-2 text-[12.5px] hover:bg-[#EDF6FA] text-[#00688C]"
                >
                  {fav.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Watchlist */}
        <div className="relative">
          <button
            onClick={() => setOpenDropdown(openDropdown === 'watch' ? null : 'watch')}
            title="Watchlist"
            className="p-1.5 rounded hover:bg-white/15 transition-colors"
          >
            <Flag className="w-4 h-4" />
          </button>
          {openDropdown === 'watch' && (
            <div className="absolute right-0 top-9 w-72 bg-white text-[#161513] border border-[#D6DFE6] rounded shadow-xl z-50 py-1">
              <div className="px-3 py-1.5 text-[11px] font-semibold uppercase text-[#5E6C7A] border-b border-[#E6ECF0]">
                Watchlist (Live ERP Metrics)
              </div>
              <button
                onClick={() => {
                  navigate('manage_requisitions');
                  setOpenDropdown(null);
                }}
                className="w-full text-left px-3 py-2 text-[12px] hover:bg-[#EDF6FA] flex justify-between"
              >
                <span>Requisitions Pending Approval</span>
                <span className="font-bold text-[#00688C]">{pendingApprovals}</span>
              </button>
              <button
                onClick={() => {
                  navigate('payables_invoices');
                  setOpenDropdown(null);
                }}
                className="w-full text-left px-3 py-2 text-[12px] hover:bg-[#EDF6FA] flex justify-between"
              >
                <span>AP Match Variances / Red Flags</span>
                <span className="font-bold text-[#C74634]">{varianceInvoices}</span>
              </button>
              <button
                onClick={() => {
                  navigate('receivables_billing');
                  setOpenDropdown(null);
                }}
                className="w-full text-left px-3 py-2 text-[12px] hover:bg-[#EDF6FA] flex justify-between"
              >
                <span>Overdue Customer Invoices</span>
                <span className="font-bold text-[#D97706]">{overdueAR}</span>
              </button>
            </div>
          )}
        </div>

        {/* Notifications */}
        <div className="relative">
          <button
            onClick={() => setOpenDropdown(openDropdown === 'notif' ? null : 'notif')}
            title="Notifications"
            className="p-1.5 rounded hover:bg-white/15 transition-colors relative"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 bg-[#C74634] text-white text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center">
                {unreadCount}
              </span>
            )}
          </button>
          {openDropdown === 'notif' && (
            <div className="absolute right-0 top-9 w-80 bg-white text-[#161513] border border-[#D6DFE6] rounded shadow-xl z-50 overflow-hidden">
              <div className="px-3 py-2 text-[12px] font-semibold bg-[#F4F6F9] border-b border-[#D6DFE6] flex justify-between">
                <span>Notifications ({unreadCount} unread)</span>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-[#EEF2F5]">
                {notifications.map((n) => (
                  <button
                    key={n.id}
                    onClick={() => {
                      markNotificationRead(n.id);
                      if (n.targetRoute) navigate(n.targetRoute, n.targetId ?? null);
                      setOpenDropdown(null);
                    }}
                    className={`w-full text-left px-3 py-2.5 hover:bg-[#EDF6FA] transition-colors ${
                      !n.read ? 'bg-[#F6FAFD]' : ''
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-[12px] font-semibold text-[#161513]">
                      {n.title.includes('Alert') ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-[#C74634]" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#2E7D32]" />
                      )}
                      {n.title}
                    </div>
                    <p className="text-[11.5px] text-[#5E5852] mt-0.5">{n.message}</p>
                    <span className="text-[10px] text-[#8C847C] mt-1 block">{n.timestamp}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* User Avatar */}
        <div className="relative ml-1">
          <button
            onClick={() => setOpenDropdown(openDropdown === 'user' ? null : 'user')}
            data-coach="user-menu"
            className="w-9 h-9 rounded-full bg-white text-[#00688C] font-bold text-[11px] flex items-center justify-center shadow-sm hover:ring-2 hover:ring-white/60 transition-all"
            title={currentUser.name}
          >
            {currentUser.initials}
          </button>
          {openDropdown === 'user' && (
            <div className="absolute right-0 top-9 w-72 bg-white text-[#161513] border border-[#D6DFE6] rounded shadow-xl z-50 overflow-hidden">
              <div className="px-4 py-3 bg-[#F4F6F9] border-b border-[#D6DFE6]">
                <div className="text-[13px] font-semibold">{currentUser.name}</div>
                {currentUser.email && <div className="text-[11px] text-[#524C46] truncate">{currentUser.email}</div>}
                {currentUser.isTeacher && <div className="text-[11px] text-[#92400E]">Teacher</div>}
                <div className="text-[11.5px] text-[#00688C] font-medium mt-0.5">{currentUser.role}</div>
                <div className="text-[11px] text-[#5E5852]">{currentUser.department}</div>
              </div>

              <div className="p-2 border-b border-[#E6ECF0]">
                <div className="px-2 py-1 text-[10.5px] font-semibold uppercase text-[#5E6C7A] flex items-center gap-1">
                  <Users className="w-3 h-3" /> Switch Role (Test SoD)
                </div>
                {DEMO_USERS.map((u) => (
                  <button
                    key={u.id}
                    onClick={() => {
                      switchUser(u.id);
                      setOpenDropdown(null);
                    }}
                    data-coach={`role-${u.roleId}`}
                    className={`w-full text-left px-2.5 py-1.5 rounded text-[12px] flex items-center justify-between ${
                      u.role === currentUser.role ? 'bg-[#EDF6FA] text-[#00688C] font-semibold' : 'hover:bg-[#F4F6F9]'
                    }`}
                  >
                    <span>{u.role}</span>
                  </button>
                ))}
              </div>

              <div className="p-1.5">
                <button
                  onClick={() => {
                    resetDemoData();
                    setOpenDropdown(null);
                  }}
                  className="w-full text-left px-3 py-2 text-[12px] hover:bg-[#FFF4F2] text-[#C74634] rounded flex items-center gap-2"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset Demo Data
                </button>
                <button
                  onClick={() => {
                    signOut();
                    setOpenDropdown(null);
                  }}
                  className="w-full text-left px-3 py-2 text-[12px] hover:bg-[#F4F6F9] text-[#312D2A] rounded flex items-center gap-2"
                >
                  <LogOut className="w-3.5 h-3.5" /> Sign Out
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      <StudentLabPackModal open={labPackOpen} onClose={() => setLabPackOpen(false)} />
    </header>
  );
};
