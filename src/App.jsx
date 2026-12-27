import { getMonthlyBudget, getReportAccountId, isIncomeTransaction } from '../supabase/functions/_shared/monthlyBudget.js'
import CashAdjustment from './components/CashAdjustment'
import InstallmentRefundModal from './components/Modals/InstallmentRefundModal'
import InstallmentLadder from './components/InstallmentLadder'
import { getInstallmentLadder } from './lib/installmentLadder'
import { installmentPurchaseKey, installmentSuffix, isInstallmentPurchase, isRefund } from './lib/installmentRefund'
import FinanceAssistant from './components/FinanceAssistant'
import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from './lib/supabaseClient'
import { logger } from './lib/logger'
import { toCamelCase, toSnakeCase } from './lib/dataTransformers'
import packageJson from '../package.json'
import { useGoldPrices } from './hooks/useGoldPrices'
import PortfolioModal from './components/Modals/PortfolioModal'
import MoneyTipModal from './components/Modals/MoneyTipModal'
import FeedbackModal from './components/Modals/FeedbackModal'
import ReminderModal from './components/Modals/ReminderModal'
import SettingsModal from './components/Modals/SettingsModal'

import { moneyTips } from './data/moneyTips'
import { requestNotificationPermission } from './lib/firebase'
import { Sun, Moon, Bell, BarChart3, Gauge, Calendar, CreditCard, Users, Trash2, Edit2, Receipt, Coins, Briefcase, Wallet, Lightbulb, MessageSquare, Plus, ArrowLeft, ArrowRight, Lock, AlertTriangle, CheckCircle, Loader2, Share2, Printer, Menu, ChevronDown, ChevronUp, ChevronRight, UserRound, Settings, Eye, EyeOff, Home, History, Undo2, CalendarDays } from 'lucide-react'

import WelcomeScreen from './components/WelcomeScreen'
import NeedsList from './components/NeedsList'
import EventsCalendar from './components/EventsCalendar'
import PaymentCalendar from './components/PaymentCalendar'
import { buildCalendarPayments } from './lib/paymentCalendar'
import PortfolioView from './components/PortfolioView'

// Auth Imports
import { useAuth } from './contexts/AuthContext'
import LoginScreen from './components/Auth/LoginScreen'
import FamilySetup from './components/Auth/FamilySetup'
import FamilyModal from './components/Modals/FamilyModal'
import { detectInitialLanguage, formatDate, formatMoney, getCurrencySymbol, normalizeCurrency, normalizeLanguage, paymentCalendarTranslations, translations } from './i18n'

const appCopy = translations.app
const appVersion = packageJson.version
function App() {
  // DEBUG İÇİN EKLENDİ - SİLECEĞİZ
  window.supabase = supabase;
  
  const { user, session, profile, loading: authLoading, signOut, setProfile } = useAuth()
  
  const [showSwitchFamilyModal, setShowSwitchFamilyModal] = useState(false)

  const handleSwitchFamily = () => {
    setShowSwitchFamilyModal(true)
  }

  const confirmSwitchFamily = async () => {
    setShowSwitchFamilyModal(false)

    if (profile?.family_id) {
      try {
        const saved = JSON.parse(localStorage.getItem('saved_families') || '[]');
        if (!saved.find(f => f.family_id === profile.family_id)) {
          saved.push({
            family_id: profile.family_id,
            name: profile.families?.name || 'Kayıtlı Aile',
            invite_code: profile.families?.invite_code
          });
          localStorage.setItem('saved_families', JSON.stringify(saved));
        }

        // don't try to update if it's the dev user to avoid hanging on failing internal supabase calls
        if (profile.id !== 'dev-user') {
          await supabase.from('profiles').update({ family_id: null }).eq('id', profile.id);
        }
      } catch (err) {
        console.error('Switch family error:', err);
      } finally {
        window.location.reload();
      }
    }
  };
  const [currentView, setCurrentView] = useState('welcome')
  const [data, setData] = useState({ users: [], accounts: [], transactions: [] })
  const [personOrder, setPersonOrder] = useState([])
  const [isPersonOrderMode, setIsPersonOrderMode] = useState(false)

  // Migration State
  const [showMigrationModal, setShowMigrationModal] = useState(false)

  // Events State
  const [events, setEvents] = useState([])

  // Active Data Helpers (Soft Delete Logic: status !== 0)
  const activeUsers = data.users 
    ? data.users
        .filter(u => u.status != 0)
        .sort((a, b) => {
          if (a.profileId === profile?.id) return -1;
          if (b.profileId === profile?.id) return 1;
          return 0;
        })
    : []
  const activeAccounts = data.accounts ? data.accounts.filter(a => a.status != 0) : []
  // Only reports see virtual cash accounts. Stored entries have no card FK.
  const reportAccounts = [...activeAccounts, ...activeUsers.map(user => ({
    id: 'cash:' + user.id, userId: user.id, name: 'Nakit'
  }))]
  const activeTransactions = (data.transactions || []).filter(t => t.status != 0).map(t =>
    t.type === 'cash' ? { ...t, accountId: getReportAccountId(t) } : t
  )

  // Authority Logic
  const isFamilyAdmin = profile?.id === profile?.families?.created_by;
  const isAuthorized = (targetUserId) => {
    if (isFamilyAdmin) return true;
    
    // Check if the current profile has CLAIMED any user in this family
    const hasClaimedAny = activeUsers.some(u => u.profileId === profile?.id);
    
    // If they haven't claimed anyone yet, everyone is accessible (initial state)
    if (!hasClaimedAny) return true;
    
    // Once they claim a person, they are restricted to ONLY that person
    const targetUser = activeUsers.find(u => u.id === targetUserId);
    return targetUser?.profileId === profile?.id;
  };

  // Filtered users for adding transactions
  const authorizedUsers = activeUsers.filter(u => isAuthorized(u.id));


  const [showAddModal, setShowAddModal] = useState(false)
  const [refundPurchase, setRefundPurchase] = useState(null)
  const [showLimitModal, setShowLimitModal] = useState(false)
  const [showSubscriptionModal, setShowSubscriptionModal] = useState(false)
  const [showCalendarPlanList, setShowCalendarPlanList] = useState(false)
  const subscriptionFormRef = useRef(null)
  const [savingCalendarPayment, setSavingCalendarPayment] = useState(false)
  const calendarPaymentSave = useRef(false)
  const [editingSubscription, setEditingSubscription] = useState(null)

  const [userLimits, setUserLimits] = useState({})

  const [limitModalUser, setLimitModalUser] = useState(null)

  const [showFutureDebtsModal, setShowFutureDebtsModal] = useState(false)
  const [expandedPeriod, setExpandedPeriod] = useState()
  const [selectedMonthDetail, setSelectedMonthDetail] = useState(null) // { monthKey, selectedUserId }
  const [expandedInstallmentId, setExpandedInstallmentId] = useState(null)
  const [showCardsModal, setShowCardsModal] = useState(false)

  // Card Management State
  const [newCardName, setNewCardName] = useState('')
  const [newCardUser, setNewCardUser] = useState(activeUsers[0]?.id)

  const [newUser, setNewUser] = useState(activeUsers[0]?.id)
  const [newAccount, setNewAccount] = useState(activeAccounts.filter(a => a.userId === activeUsers[0]?.id)[0]?.id)
  const [amount, setAmount] = useState('')
  const [description, setDescription] = useState('')
  const [transactionCategory, setTransactionCategory] = useState('other')
  const [categoryTouched, setCategoryTouched] = useState(false)
  const [date, setDate] = useState(new Date().toISOString().split('T')[0])
  const [isInstallment, setIsInstallment] = useState(false)

  const [installmentAmountMode, setInstallmentAmountMode] = useState('total') // total: toplam tutar, monthly: taksit tutari
  const [installmentCount, setInstallmentCount] = useState(3)
  const [transactionStep, setTransactionStep] = useState(1) // 1: Amount, 2: Details

  const [subscriptions, setSubscriptions] = useState(() => {
    const saved = localStorage.getItem('subscriptions')
    return saved ? JSON.parse(saved) : []
  })
  const [subscriptionName, setSubscriptionName] = useState('')
  const [subscriptionAmount, setSubscriptionAmount] = useState('')
  const [subscriptionUser, setSubscriptionUser] = useState(activeUsers[0]?.id || '')
  const [subscriptionAccount, setSubscriptionAccount] = useState(activeAccounts[0]?.id || '')
  const [subscriptionPaymentType, setSubscriptionPaymentType] = useState('subscription')
  const [subscriptionTotalInstallments, setSubscriptionTotalInstallments] = useState('')
  const [subscriptionPaidInstallments, setSubscriptionPaidInstallments] = useState('')
  const [subscriptionDueDay, setSubscriptionDueDay] = useState('15')

  // User Management State
  const [showUserModal, setShowUserModal] = useState(false)
  const [newUserName, setNewUserName] = useState('')

  // Edit State
  const [editingTransaction, setEditingTransaction] = useState(null)

  // User Symbol Selection State
  const [showSymbolPicker, setShowSymbolPicker] = useState(false)
  const [selectedUserForSymbol, setSelectedUserForSymbol] = useState(null)
  const [availableSymbols] = useState(['👤', '👨', '👩', '👔', '🏠', '👶', '🐱', '🐶', '🚗', '🚲', '🍕', '☕', '🎮', '💡', '💰', '📉', '📈', '🚀', '⭐', '❤️'])

  // Account Detail Modal State (Drill-down from Account Summaries)
  const [selectedUserSummary, setSelectedUserSummary] = useState(null)

  // Notification State
  const [showNotification, setShowNotification] = useState(false)

  // Transaction Delete Confirmation State
  const [showDeleteConfirmModal, setShowDeleteConfirmModal] = useState(false)
  const [transactionToDelete, setTransactionToDelete] = useState(null)
  const [installmentDeleteChoice, setInstallmentDeleteChoice] = useState(null)

  // Toggled Section States
  const [showExtractModal, setShowExtractModal] = useState(false)
  const [showPortfolioModal, setShowPortfolioModal] = useState(false)

  // Portfolio State
  const [portfolio, setPortfolio] = useState(() => {
    const saved = localStorage.getItem('portfolio')
    return saved ? JSON.parse(saved) : {
      lastTotal: 0,
      lastUpdated: null,
      items: { gram: 0, gram22: 0, ceyrek: 0, yarim: 0, tam: 0, cumhuriyet: 0, ethereum: 0, usd: 0, eur: 0, custom: [] },
      customPrices: {}
    }
  })

  // Save portfolio to localStorage
  useEffect(() => {
    localStorage.setItem('portfolio', JSON.stringify(portfolio))
  }, [portfolio])
  const { goldPrices, goldFetchError, fetchGoldPrices, lastUpdateTime } = useGoldPrices()

  const [showFeedbackModal, setShowFeedbackModal] = useState(false)
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [showSettingsModal, setShowSettingsModal] = useState(false)
  const [showFamilyModal, setShowFamilyModal] = useState(false)
  const [showIncomeModal, setShowIncomeModal] = useState(false)
  const [showUpcomingPaymentsModal, setShowUpcomingPaymentsModal] = useState(false)
  const [incomeAmount, setIncomeAmount] = useState('')
  const [incomeDescription, setIncomeDescription] = useState('')
  const [incomeDate, setIncomeDate] = useState(() => new Date().toISOString().split('T')[0])
  const [incomeFrequency, setIncomeFrequency] = useState('monthly')
  const [expandedIncomeHistoryKeys, setExpandedIncomeHistoryKeys] = useState([])
  const [incomeUser, setIncomeUser] = useState(activeUsers[0]?.id || '')
  const [incomeAccount, setIncomeAccount] = useState(activeAccounts[0]?.id || '')
  const incomeModalScrollRef = useRef(null)
  const incomeAmountInputRef = useRef(null)
  const [cashFlowUser, setCashFlowUser] = useState('all')
  const [cashFlowStartDate, setCashFlowStartDate] = useState('')
  const [cashFlowEndDate, setCashFlowEndDate] = useState('')
  const [cashFlowMode, setCashFlowMode] = useState('days')
  const [showCashFlowCustomDates, setShowCashFlowCustomDates] = useState(false)

  // Reset Password Modal
  const [showPasswordModal, setShowPasswordModal] = useState(false)
  const [passwordInput, setPasswordInput] = useState('')

  // Menu Reordering State
  const defaultMenuOrder = ['future', 'cashflow', 'paymentCalendar', 'limit', 'extract', 'settings']
  const [menuOrder, setMenuOrder] = useState(() => {
    const saved = localStorage.getItem('menuOrder')
    if (saved) {
      const parsed = JSON.parse(saved)
      const finalOrder = parsed.filter(item => !['feedback', 'portfolio', 'cards', 'users', 'reset', 'family', 'subscriptions'].includes(item))
      if (!finalOrder.includes('cashflow')) finalOrder.splice(Math.min(1, finalOrder.length), 0, 'cashflow')
      if (!finalOrder.includes('paymentCalendar')) finalOrder.splice(2, 0, 'paymentCalendar')
      if (!finalOrder.includes('settings')) finalOrder.push('settings')
      return finalOrder
    }
    return defaultMenuOrder
  })
  const [showResetConfirmModal, setShowResetConfirmModal] = useState(false)

  /* Success Modal */
  const [showSuccessModal, setShowSuccessModal] = useState(false)
  const [successMessage, setSuccessMessage] = useState('')

  const [reorderMode, setReorderMode] = useState(false)
  const [swapSource, setSwapSource] = useState(null)

  // Save menu order to localStorage
  useEffect(() => {
    localStorage.setItem('menuOrder', JSON.stringify(menuOrder))
  }, [menuOrder])


  /* Money Tip Logic */
  const [showTipModal, setShowTipModal] = useState(false)
  const [currentTip, setCurrentTip] = useState(null)

  const handleShowTip = () => {
    const randomTip = moneyTips[Math.floor(Math.random() * moneyTips.length)]
    setCurrentTip(randomTip)
    setShowTipModal(true)
    // Auto close after 8 seconds
    setTimeout(() => {
      setShowTipModal(false)
    }, 8000)
  }



  // Extract Filter
  const [extractFilterUser, setExtractFilterUser] = useState(null)
  const [extractMonth, setExtractMonth] = useState(() => {
    const date = new Date()
    date.setMonth(date.getMonth() - 1)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
  })


  // Dark Mode State
  const [darkMode, setDarkMode] = useState(() => {
    return localStorage.getItem('theme') === 'dark'
  })

  const toggleTheme = () => setDarkMode(prev => !prev)

  const [language, setLanguageState] = useState(detectInitialLanguage)
  const [currency, setCurrencyState] = useState(() => normalizeCurrency(localStorage.getItem('currency')))
  const [showLanguagePrompt, setShowLanguagePrompt] = useState(() => !localStorage.getItem('language'))

  // Theme Sync Effect
  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark')
      localStorage.setItem('theme', 'dark')
    } else {
      document.documentElement.classList.remove('dark')
      localStorage.setItem('theme', 'light')
    }
  }, [darkMode])

  const setLanguage = useCallback((nextLanguage) => {
    setLanguageState(normalizeLanguage(nextLanguage))
    setShowLanguagePrompt(false)
  }, [])

  const setCurrency = useCallback((nextCurrency) => {
    setCurrencyState(normalizeCurrency(nextCurrency))
  }, [])

  useEffect(() => {
    localStorage.setItem('language', language)
    document.documentElement.lang = language
  }, [language])

  useEffect(() => {
    localStorage.setItem('currency', currency)
  }, [currency])

  const t = appCopy[language] || appCopy.tr
  const refundCopy = translations.refund[language] || translations.refund.tr
  const money = useCallback((value, options = {}) => formatMoney(value, { language, currency, ...options }), [language, currency])
  const dateLabel = useCallback((value, options = {}) => formatDate(value, { language, ...options }), [language])
  const currencySymbol = getCurrencySymbol(currency)


  // Balance Privacy State
  const [isBalanceHidden, setIsBalanceHidden] = useState(() => {
    return localStorage.getItem('isBalanceHidden') === 'true'
  })

  // Save privacy state to localStorage
  useEffect(() => {
    localStorage.setItem('isBalanceHidden', isBalanceHidden)
  }, [isBalanceHidden])

  // Supabase Sync Logic
  const isSupabaseConfigured = import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY
  const isLocalRuntime = typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname.startsWith('192.168.') ||
      window.location.hostname.endsWith('.local'))

  const personOrderStorageKey = `dashboard-person-order:${user?.id || profile?.id || 'local'}`
  const orderedDashboardUsers = [...activeUsers].sort((firstUser, secondUser) => {
    const firstPosition = personOrder.indexOf(firstUser.id)
    const secondPosition = personOrder.indexOf(secondUser.id)
    const normalizedFirstPosition = firstPosition === -1 ? activeUsers.length : firstPosition
    const normalizedSecondPosition = secondPosition === -1 ? activeUsers.length : secondPosition
    return normalizedFirstPosition - normalizedSecondPosition
  })

  useEffect(() => {
    if (!user?.id) {
      setPersonOrder([])
      return
    }

    const savedOrder = JSON.parse(localStorage.getItem(personOrderStorageKey) || '[]')
    setPersonOrder(Array.isArray(savedOrder) ? savedOrder : [])
    if (isLocalRuntime || !isSupabaseConfigured) return

    let isActive = true
    supabase
      .from('user_dashboard_preferences')
      .select('person_order')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data: preferences, error }) => {
        if (!isActive || error || !Array.isArray(preferences?.person_order)) return
        setPersonOrder(preferences.person_order)
        localStorage.setItem(personOrderStorageKey, JSON.stringify(preferences.person_order))
      })

    return () => {
      isActive = false
    }
  }, [isLocalRuntime, isSupabaseConfigured, personOrderStorageKey, user?.id])

  const savePersonOrder = async (nextOrder) => {
    setPersonOrder(nextOrder)
    localStorage.setItem(personOrderStorageKey, JSON.stringify(nextOrder))

    if (isLocalRuntime || !isSupabaseConfigured || !user?.id) return

    const { error } = await supabase
      .from('user_dashboard_preferences')
      .upsert({ user_id: user.id, person_order: nextOrder, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })

    if (error) console.error('Kişi sırası kaydedilemedi:', error)
  }

  const moveDashboardUser = (userId, direction) => {
    const nextOrder = orderedDashboardUsers.map(item => item.id)
    const currentIndex = nextOrder.indexOf(userId)
    const nextIndex = currentIndex + direction
    if (currentIndex < 0 || nextIndex < 0 || nextIndex >= nextOrder.length) return

    const displacedUserId = nextOrder[nextIndex]
    nextOrder[nextIndex] = nextOrder[currentIndex]
    nextOrder[currentIndex] = displacedUserId
    savePersonOrder(nextOrder)
  }

  // Swipe and Pull Logic
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [pullStartY, setPullStartY] = useState(0)
  const [pullMoveY, setPullMoveY] = useState(0)
  const [touchStartX, setTouchStartX] = useState(0)
  const [touchEndX, setTouchEndX] = useState(0)

  const scrollContainerRef = useRef(null)
  const budgetDetailScrollRef = useRef(null)
  const futureDebtsListRef = useRef(null)
  const currentMonthRef = useRef(null)
  const futureDebtsScrollTimeoutRef = useRef(null)

  // Auto-scroll to current month in Future Debts Modal and Budget Detail List
  useEffect(() => {
    const isShowingList = (showFutureDebtsModal || (currentView === 'budgetDetail' && !selectedMonthDetail));

    if (isShowingList) {
      if (futureDebtsScrollTimeoutRef.current) {
        clearTimeout(futureDebtsScrollTimeoutRef.current)
      }

      futureDebtsScrollTimeoutRef.current = setTimeout(() => {
        if (currentMonthRef.current) {
          currentMonthRef.current.scrollIntoView({ behavior: 'auto', block: 'center' })
        }
      }, 0)
    }
    return () => {
      if (futureDebtsScrollTimeoutRef.current) {
        clearTimeout(futureDebtsScrollTimeoutRef.current)
      }
    }
  }, [showFutureDebtsModal, currentView, selectedMonthDetail])

  useEffect(() => {
    if (currentView === 'budgetDetail' && selectedMonthDetail && budgetDetailScrollRef.current) {
      budgetDetailScrollRef.current.scrollTo({ top: 0, behavior: 'auto' })
    }
  }, [currentView, selectedMonthDetail?.monthKey, selectedMonthDetail?.selectedUserId])

  // Reminder State
  const [showReminderModal, setShowReminderModal] = useState(false)
  const [upcomingEvents, setUpcomingEvents] = useState([])

  // Notification Registration Effect
  useEffect(() => {
    const setupNotifications = async () => {
      console.log('Notification setup starting...', { isSupabaseConfigured, profileId: profile?.id });
      
      // Don't run if Supabase not configured or profile not loaded
      if (!isSupabaseConfigured || !profile?.id) {
        console.log('Notification setup skipped: Supabase not configured or profile missing');
        return;
      }

      try {
        const token = await requestNotificationPermission();
        if (token) {
          console.log('Notification token received:', token);
          
          const mockUUID = '00000000-0000-0000-0000-000000000000';
          // If we are in dev-user mode, skip DB save but update UI for testing
          if (profile.id === mockUUID) {
            console.log('Dev mode: Skipping DB save, updating local state only.');
            if (setProfile) {
              setProfile(prev => ({ ...prev, fcm_token: token }));
            }
            return;
          }

          // Real user: Save to Supabase
          const { error } = await supabase
            .from('profiles')
            .update({ fcm_token: token })
            .eq('id', profile.id);
            
          if (error) {
            console.error('Error saving FCM token to Supabase:', error);
          } else {
            console.log('FCM token successfully saved to Supabase');
            // Update local state so UI reflects it immediately
            if (setProfile) {
              setProfile(prev => ({ ...prev, fcm_token: token }));
            }
          }
        } else {
          console.warn('No notification token received (Permission denied or setup failed)');
        }
      } catch (err) {
        console.error('Notification setup failed with error:', err);
      }
    };

    // Delay slightly to not block initial load
    const timer = setTimeout(setupNotifications, 5000);
    return () => clearTimeout(timer);
  }, [isSupabaseConfigured, profile?.id]);

  const fetchInitialData = useCallback(async () => {
    if (!isSupabaseConfigured || !profile?.family_id) return

    try {
      const familyId = profile.family_id
      const isLocalDevFamily = familyId === '11111111-1111-1111-1111-111111111111'

      async function loadTransactions() {
        const rows = []
        const pageSize = 500
        let lastId
        while (true) {
          let query = supabase.from('transactions').select('*')
            .eq('family_id', familyId).order('id').limit(pageSize)
          if (lastId !== undefined) query = query.gt('id', lastId)
          const { data: page, error } = await query
          if (error) return { data: null, error }
          rows.push(...page)
          if (page.length < pageSize) return { data: rows, error: null }
          lastId = page[page.length - 1].id
        }
      }

      const [
        { data: users, error: uErr },
        { data: accounts, error: aErr },
        { data: transactions, error: tErr },
        { data: userLimitsData, error: lErr },
        { data: portfolioData, error: pErr },
        { data: eventsData, error: eventsError },
        { data: recurringPaymentsData, error: recurringPaymentsError }
      ] = await Promise.all([
        supabase.from('users').select('*').eq('family_id', familyId),
        supabase.from('accounts').select('*').eq('family_id', familyId),
        loadTransactions(),
        supabase.from('user_limits').select('*').eq('family_id', familyId),
        supabase.from('portfolios').select('*').eq('family_id', familyId),
        supabase.from('events').select('*').eq('family_id', familyId),
        supabase.from('recurring_payments').select('*').eq('family_id', familyId).neq('status', 0).order('created_at', { ascending: true })
      ]);

      if (uErr || aErr || tErr) {
        console.warn('Bazı tablolar henüz hazır değil (Schema lag). Refresh bekleniyor...', {uErr, aErr, tErr})
      }

      if (recurringPaymentsError) {
        console.warn('Tekrarlayan ödemeler tablosu hazır değil. SQL scriptini çalıştırdıktan sonra DB senkronu aktif olacak.', recurringPaymentsError)
      }

      if (users && accounts && transactions) {
        // Transform snake_case from DB to camelCase for App
        setData({
          users: toCamelCase(users),
          accounts: toCamelCase(accounts),
          transactions: toCamelCase(transactions)
        })
      }

      if (eventsData) {
        setEvents(eventsData.map(e => ({
          id: e.id,
          date: e.date,
          title: e.title,
          description: e.description,
          time: e.time
        })))
      }

      if (recurringPaymentsData) {
        const migrationKey = `recurring_payments_migrated_${familyId}`
        const localSubscriptions = JSON.parse(localStorage.getItem('subscriptions') || '[]')

        if ((isLocalRuntime || isLocalDevFamily) && recurringPaymentsData.length === 0 && localSubscriptions.length > 0) {
          setSubscriptions(localSubscriptions)
        } else if (!isLocalRuntime && !isLocalDevFamily && recurringPaymentsData.length === 0 && localSubscriptions.length > 0 && localStorage.getItem(migrationKey) !== 'true') {
          const migratedPayments = localSubscriptions
            .filter(item => item.status !== 0)
            .map(item => buildRecurringPaymentPayload(item, familyId))
            .filter(item => item.amount > 0)

          if (migratedPayments.length > 0) {
            const { error: migrationError } = await supabase.from('recurring_payments').upsert(migratedPayments)
            if (migrationError) {
              console.error('Recurring payments migration error:', migrationError)
            } else {
              localStorage.setItem(migrationKey, 'true')
              setSubscriptions(toCamelCase(migratedPayments))
            }
          }
        } else {
          setSubscriptions(toCamelCase(recurringPaymentsData))
        }
      }

      if (userLimitsData) {
        const limitsObj = {}
        userLimitsData.forEach(l => {
          limitsObj[l.user_id] = l.limit_amount
        })
        setUserLimits(limitsObj)
      }

      if (portfolioData && portfolioData.length > 0) {
        try {
          const p = portfolioData[0];

            if (p) {
              const items = typeof p.items === 'string' ? JSON.parse(p.items) : (p.items || {});
              setPortfolio({
                lastTotal: p.last_total,
              lastUpdated: p.last_updated,
              items: items,
              customPrices: items.customPrices || {}
            });
          }
        } catch (e) { console.error("Portfolio parse error", e) }
      } else {
        setPortfolio({
          lastTotal: 0,
          lastUpdated: null,
          items: { gram: 0, gram22: 0, ceyrek: 0, yarim: 0, tam: 0, cumhuriyet: 0, ethereum: 0, usd: 0, eur: 0, custom: [] },
          customPrices: {}
        });
      }

    } catch (error) {
      logger.error('App.fetchInitialData error', { error: error.message, stack: error.stack })
    }
  }, [isSupabaseConfigured, isLocalRuntime, profile?.family_id])

  useEffect(() => {
    fetchInitialData()

    if (!isSupabaseConfigured) return

    // Real-time subscriptions
    const transactionSubscription = supabase
      .channel('public:transactions')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions' }, fetchInitialData)
      .subscribe()

    const recurringPaymentSubscription = supabase
      .channel('public:recurring_payments')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'recurring_payments' }, fetchInitialData)
      .subscribe()

    return () => {
      supabase.removeChannel(transactionSubscription)
      supabase.removeChannel(recurringPaymentSubscription)
    }
  }, [isSupabaseConfigured, fetchInitialData])

  // Check for Orphan Data (Migration Check)
  useEffect(() => {
    const checkOrphans = async () => {
      if (profile?.family_id) {
        // Check multiple tables for orphans with safe error handling
        const getCount = async (table) => {
          const { count, error } = await supabase.from(table).select('*', { count: 'exact', head: true }).is('family_id', null)
          return error ? 0 : (count || 0)
        }

        const [tCount, uCount, aCount, eCount, nCount] = await Promise.all([
          getCount('transactions'),
          getCount('users'),
          getCount('accounts'),
          getCount('events'),
          getCount('needs_list')
        ]);

        if (tCount > 0 || uCount > 0 || aCount > 0 || eCount > 0 || nCount > 0) {
          setShowMigrationModal(true)
        }
      }
    }
    checkOrphans()
  }, [profile])


  const handleTouchStart = (e) => {
    setTouchStartX(e.touches[0].clientX)
    // Only enable pull to refresh if we are at the top of the scroll container
    if (scrollContainerRef.current && scrollContainerRef.current.scrollTop === 0) {
      setPullStartY(e.touches[0].clientY)
    } else {
      setPullStartY(0)
    }
  }

  const handleTouchMove = (e) => {
    setTouchEndX(e.touches[0].clientX)
    if (!pullStartY) return

    const currentY = e.touches[0].clientY
    const diff = currentY - pullStartY

    // Only allow pulling down and limit the visual pull distance
    if (diff > 0 && diff < 200) {
      // Check if we are still at top (user might have scrolled down then up without lifting finger, simplified check)
      if (scrollContainerRef.current && scrollContainerRef.current.scrollTop === 0) {
        setPullMoveY(diff)
      }
    }
  }

  const closeBudgetDetail = () => {
    if (!selectedMonthDetail?.fromPeriodSummary) {
      setCurrentView('economy');
      setExpandedPeriod(undefined);
    }
    setSelectedMonthDetail(null);
  }

  const handleTouchEnd = async () => {
    // Check for Left-to-Right swipe (Back)
    if (touchStartX && touchEndX && (touchEndX - touchStartX > 120)) {
      if (currentView === 'budgetDetail') {
        closeBudgetDetail();
      } else if (currentView === 'portfolio') {
        setCurrentView('economy');
      } else {
        setCurrentView('welcome');
      }
      setTouchStartX(0)
      setTouchEndX(0)
      return
    }

    if (pullMoveY > 100) { // Threshold to trigger refresh
      setIsRefreshing(true)
      setPullMoveY(100) // Snap to loading position
      await fetchInitialData()
      setTimeout(() => {
        setIsRefreshing(false)
        setPullMoveY(0)
      }, 500)
    } else {
      setPullMoveY(0) // Snap back if threshold not met
    }
    setPullStartY(0)
    setTouchStartX(0)
    setTouchEndX(0)
  }

  // Function to save to Supabase
  const syncToSupabase = async (newData, newLimits) => {
    if (!isSupabaseConfigured || !profile?.family_id) return

    try {
      const familyId = profile.family_id
      
      const addFamilyId = (items) => items.map(item => ({ ...toSnakeCase([item])[0], family_id: familyId }))
      const addFamilyIdToTransactions = (items) => items.map(item => {
        const normalized = { ...toSnakeCase([item])[0], family_id: familyId }
        delete normalized.category
        return normalized
      })

      // Transform camelCase from App to snake_case for DB
      if (newData.users) await supabase.from('users').upsert(addFamilyId(newData.users))
      if (newData.accounts) await supabase.from('accounts').upsert(addFamilyId(newData.accounts))
      if (newData.transactions?.length) {
        const rows = addFamilyIdToTransactions(newData.transactions)
        const byId = new Map(rows.map(row => [String(row.id), row]))
        const { error } = await supabase.from('transactions').upsert([...byId.values()])
        if (error) alert(`İşlemler kaydedilemedi: ${error.message}`)
      }

      const limitsArray = Object.entries(newLimits).map(([user_id, limit_amount]) => ({
        user_id,
        limit_amount,
        family_id: familyId
      }))
      if (limitsArray.length > 0) await supabase.from('user_limits').upsert(limitsArray)
    } catch (error) {
      console.error('Error syncing to Supabase:', error)
    }
  }

  const syncPortfolioToSupabase = async (newPortfolio) => {
    if (!isSupabaseConfigured || !profile?.family_id) return
    try {
      await supabase.from('portfolios').upsert({
        id: `portfolio_${profile.family_id}`,
        family_id: profile.family_id,
        last_total: newPortfolio.lastTotal,
        last_updated: new Date().toISOString(),
        items: newPortfolio.items 
      })
    } catch (error) {
      console.error('Error syncing portfolio:', error)
    }
  }

  // Sync Events handled via direct actions
  /*
  useEffect(() => {
    // Logic moved to direct handlers
  }, [events])
  */

  const handleAddEvent = async (newEvent) => {
    setEvents(prev => [...prev, newEvent])

    if (isSupabaseConfigured && profile?.family_id) {
      try {
        await supabase.from('events').insert({
          id: newEvent.id,
          date: newEvent.date,
          title: newEvent.title,
          description: newEvent.description,
          time: newEvent.time,
          family_id: profile.family_id
        })
      } catch (e) {
        console.error("Event add error", e)
        alert("Etkinlik kaydedilirken hata oluştu: " + e.message + "\n\nDetay: " + JSON.stringify(e))
      }
    }
  }

  const handleDeleteEvent = async (eventId) => {
    setEvents(prev => prev.filter(e => e.id !== eventId))

    if (isSupabaseConfigured) {
      try {
        await supabase.from('events').delete().eq('id', eventId)
      } catch (e) { console.error("Event delete error", e) }
    }
  }

  const handleUpdateEvent = async (updatedEvent) => {
    setEvents(prev => prev.map(e => e.id === updatedEvent.id ? updatedEvent : e))

    if (isSupabaseConfigured) {
      try {
        await supabase.from('events').update({
          date: updatedEvent.date,
          title: updatedEvent.title,
          description: updatedEvent.description,
          time: updatedEvent.time
        }).eq('id', updatedEvent.id)
      } catch (e) { console.error("Event update error", e) }
    }
  }


  // Update data sync effect - Supabase only
  useEffect(() => {
    syncToSupabase(data, userLimits)
  }, [data, userLimits])

  // Portfolio Sync - Supabase only
  useEffect(() => {
    syncPortfolioToSupabase(portfolio)
  }, [portfolio])

  // Last Visit Tracking (localStorage)
  useEffect(() => {
    const lastVisit = localStorage.getItem('lastVisitDate')
    const now = new Date()

    if (lastVisit) {
      const daysSince = (now - new Date(lastVisit)) / (1000 * 60 * 60 * 24)
      if (daysSince >= 5) {
        setShowNotification(true)
      }
    }

    localStorage.setItem('lastVisitDate', now.toISOString())
  }, [])




  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const getPreviousMonthKey = () => {
    const date = new Date(now.getFullYear(), now.getMonth() - 1, 1)
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
  }

  const parseMoneyInput = (value) => {
    if (!value) return NaN
    let safeValue = value.toString()
    if (safeValue.includes('.') && safeValue.includes(',')) {
      safeValue = safeValue.replace(/\./g, '').replace(',', '.')
    } else if (safeValue.includes(',')) {
      safeValue = safeValue.replace(',', '.')
    }
    return parseFloat(safeValue)
  }

  const getDisplayDescription = (value) => {
    return (value || '').replace(/\s*\[(abonelik|tekrar|kategori|taksit|gelir|iade):[^\]]+\]/g, '').trim()
  }

  const expenseCategories = [
    { id: 'market', tr: 'Market', en: 'Groceries', keywords: ['market', 'migros', 'carrefour', 'sok', 'şok', 'bim', 'a101', 'grocery'] },
    { id: 'transport', tr: 'Ulaşım', en: 'Transport', keywords: ['benzin', 'mazot', 'shell', 'opet', 'bp', 'otobus', 'otobüs', 'metro', 'taksi', 'taxi', 'fuel'] },
    { id: 'bill', tr: 'Fatura', en: 'Bills', keywords: ['elektrik', 'su', 'dogalgaz', 'doğalgaz', 'internet', 'telefon', 'fatura', 'bill'] },
    { id: 'rent', tr: 'Kira', en: 'Rent', keywords: ['kira', 'rent'] },
    { id: 'subscription', tr: 'Abonelik', en: 'Subscription', keywords: ['netflix', 'spotify', 'youtube', 'abonelik', 'subscription', 'prime', 'disney'] },
    { id: 'health', tr: 'Sağlık', en: 'Health', keywords: ['eczane', 'hastane', 'doktor', 'ilaç', 'ilac', 'pharmacy', 'hospital'] },
    { id: 'education', tr: 'Eğitim', en: 'Education', keywords: ['okul', 'kurs', 'kitap', 'egitim', 'eğitim', 'school', 'course'] },
    { id: 'entertainment', tr: 'Eğlence', en: 'Entertainment', keywords: ['sinema', 'cafe', 'kahve', 'restoran', 'restaurant', 'oyun', 'game'] },
    { id: 'other', tr: 'Diğer', en: 'Other', keywords: [] }
  ]

  const inferTransactionCategory = (text = '', type = '') => {
    if (type === 'gelir') return 'income'
    if (['abonelik', 'subscription', 'fixed', 'debt'].includes(type)) return 'subscription'
    const normalized = text.toLocaleLowerCase('tr-TR')
    return expenseCategories.find(category =>
      category.id !== 'other' && category.keywords.some(keyword => normalized.includes(keyword))
    )?.id || 'other'
  }

  const getStoredTransactionCategory = (transaction) => {
    const marker = transaction?.description?.match(/\[kategori:([^\]]+)\]/)?.[1]
    return transaction?.category || marker || inferTransactionCategory(transaction?.description || '', transaction?.type)
  }

  const withCategoryMarker = (text, categoryId) => {
    const clean = getDisplayDescription(text)
    const category = categoryId || inferTransactionCategory(clean)
    return `${clean} [kategori:${category}]`
  }

  const getCategoryMeta = (categoryId, type = '') => {
    if (type === 'gelir' || categoryId === 'income') {
      return { id: 'income', label: language === 'en' ? 'Income' : 'Gelir', className: 'bg-green-50 dark:bg-green-900/30 text-green-600 dark:text-green-300 border-green-100 dark:border-green-800/50' }
    }
    const category = expenseCategories.find(item => item.id === categoryId) || expenseCategories.find(item => item.id === 'other')
    return {
      id: category.id,
      label: language === 'en' ? category.en : category.tr,
      className: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300 border-slate-200 dark:border-slate-700'
    }
  }

  useEffect(() => {
    if (!categoryTouched) {
      setTransactionCategory(inferTransactionCategory(description))
    }
  }, [description, categoryTouched])

  const recurringPaymentTypes = {
    subscription: { label: 'Abonelik', shortLabel: 'Abonelik', helper: 'Netflix, Spotify, internet gibi iptal edilebilir servisler' },
    debt: { label: 'Kredi / Borç', shortLabel: 'Borç', helper: 'Ev kredisi, araç kredisi, ihtiyaç kredisi gibi bitişi olan ödemeler' }
  }

  const getRecurringPaymentType = (item) => {
    if (item?.paymentType === 'fixed') {
      return { label: 'Sabit Gider', shortLabel: 'Sabit' }
    }
    return recurringPaymentTypes[item?.paymentType || 'subscription'] || recurringPaymentTypes.subscription
  }

  const getRecurringTransactionLabel = (type) => {
    if (type === 'debt') return recurringPaymentTypes.debt.shortLabel
    if (type === 'fixed') return 'Sabit'
    if (type === 'subscription' || type === 'abonelik') return recurringPaymentTypes.subscription.shortLabel
    return null
  }

  const isExpenseTransaction = (transaction) => !isIncomeTransaction(transaction)
  const getSignedTransactionAmount = (transaction) => isIncomeTransaction(transaction) ? transaction.amount : -transaction.amount
  const formatTransactionAmount = (transaction) => `${isIncomeTransaction(transaction) ? '+' : ''}${money(transaction.amount)}`
  const getTransactionAmountClass = (transaction) => isIncomeTransaction(transaction) || isRefund(transaction)
    ? 'text-green-600 dark:text-green-400'
    : 'text-indigo-600 dark:text-indigo-400'

  const normalizeRecurringPaymentType = (type) => {
    if (type === 'debt' || type === 'fixed' || type === 'subscription') return type
    if (type === 'abonelik') return 'subscription'
    return 'subscription'
  }

  const buildRecurringPaymentPayload = (payment, familyId) => ({
    id: String(payment.id || `recurring-${Date.now()}`),
    family_id: familyId,
    user_id: payment.userId || payment.user_id || null,
    account_id: payment.accountId || payment.account_id || null,
    payment_type: normalizeRecurringPaymentType(payment.paymentType || payment.payment_type || payment.type),
    name: payment.name || payment.description || 'Tekrarlayan ödeme',
    amount: Number(payment.amount) || 0,
    due_day: Math.min(Math.max(parseInt(payment.dueDay || payment.due_day || 15, 10) || 15, 1), 28),
    total_installments: payment.totalInstallments ?? payment.total_installments ?? null,
    paid_installments: payment.paidInstallments ?? payment.paid_installments ?? null,
    start_date: payment.startDate || payment.start_date || null,
    end_date: payment.endDate || payment.end_date || null,
    status: payment.status ?? 1
  })

  const saveRecurringPaymentToSupabase = async (payment) => {
    if (!isSupabaseConfigured) {
      console.error('Recurring payment was not saved: Supabase is not configured.')
      return { ok: false, message: 'Supabase bağlantısı yapılandırılmamış.' }
    }
    if (!profile?.family_id) {
      console.error('Recurring payment was not saved: profile.family_id is missing.')
      return { ok: false, message: 'Aile/profil bağlantısı bulunamadı.' }
    }

    const payload = buildRecurringPaymentPayload(payment, profile.family_id)

    const { error } = await supabase.from('recurring_payments').upsert(payload)
    if (error) {
      console.error('Error saving recurring payment:', error)
      return { ok: false, code: error.code, message: error.message }
    }
    return { ok: true }
  }

  const deleteRecurringPaymentFromSupabase = async (paymentId, requireConfirmation = false) => {
    if (!isSupabaseConfigured || !profile?.family_id) return false

    const update = supabase
      .from('recurring_payments')
      .update({ status: 0 })
      .eq('id', paymentId)
      .eq('family_id', profile.family_id)
    const { error } = await (requireConfirmation ? update.select('id').single() : update)

    if (error) {
      console.error('Error deleting recurring payment:', error)
      return false
    }
    return true
  }

  const getRecurringInstallmentInfo = (item) => {
    if ((item?.paymentType || 'subscription') !== 'debt') return null
    const total = Number(item.totalInstallments) || 0
    const paid = Number(item.paidInstallments) || 0
    if (!total) return null
    const nextInstallment = Math.min(paid + 1, total)
    const remainingAfterThisMonth = Math.max(total - nextInstallment, 0)
    const remainingDebt = remainingAfterThisMonth * (Number(item.amount) || 0)
    return { total, paid, nextInstallment, remainingAfterThisMonth, remainingDebt }
  }

  useEffect(() => {
    localStorage.setItem('subscriptions', JSON.stringify(subscriptions))
  }, [subscriptions])

  useEffect(() => {
    if (!subscriptionUser && activeUsers.length > 0) {
      setSubscriptionUser(activeUsers[0].id)
    }
  }, [activeUsers, subscriptionUser])

  useEffect(() => {
    if (currentView === 'paymentCalendar' && editingSubscription) return
    const userAccounts = activeAccounts.filter(a => a.userId === subscriptionUser)
    const selectableAccounts = userAccounts.length > 0 ? userAccounts : activeAccounts
    if ((!subscriptionAccount || !selectableAccounts.some(a => a.id === subscriptionAccount)) && selectableAccounts.length > 0) {
      setSubscriptionAccount(selectableAccounts[0].id)
    }
  }, [activeAccounts, subscriptionAccount, subscriptionUser, currentView, editingSubscription])

  useEffect(() => {
    if (!incomeUser && activeUsers.length > 0) {
      setIncomeUser(activeUsers[0].id)
    }
  }, [activeUsers, incomeUser])

  useEffect(() => {
    const userAccounts = activeAccounts.filter(a => a.userId === incomeUser)
    const selectableAccounts = userAccounts.length > 0 ? userAccounts : activeAccounts
    if ((!incomeAccount || !selectableAccounts.some(a => a.id === incomeAccount)) && selectableAccounts.length > 0) {
      setIncomeAccount(selectableAccounts[0].id)
    }
  }, [activeAccounts, incomeAccount, incomeUser])

  useEffect(() => {
    if (!subscriptions.length || !activeAccounts.length) return

    const todayKey = formatDateKey(getIstanbulToday())
    const isFutureGeneratedRecurring = (transaction) => {
      return transaction.status !== 0 &&
        transaction.date > todayKey &&
        /\[tekrar:[^\]]+\]/.test(transaction.description || '')
    }

    if (data.transactions.some(isFutureGeneratedRecurring)) {
      setData(prev => ({
        ...prev,
        transactions: prev.transactions.filter(transaction => !isFutureGeneratedRecurring(transaction))
      }))
      return
    }

    const generatedTransactions = subscriptions
      .filter(subscription => subscription.status !== 0)
      .filter(subscription => activeAccounts.some(account => account.id === subscription.accountId))
      .filter(subscription => {
        const dueDay = String(Math.min(Math.max(Number(subscription.dueDay) || 15, 1), 28)).padStart(2, '0')
        const dueDateKey = `${currentMonth}-${dueDay}`
        if (dueDateKey > todayKey) return false

        const marker = `[tekrar:${subscription.id}:${currentMonth}]`
        const id = `sub-${subscription.id}-${currentMonth}`
        return !data.transactions.some(t => t.id === id || t.description?.includes(marker))
      })
      .map(subscription => {
        const dueDay = String(Math.min(Math.max(Number(subscription.dueDay) || 15, 1), 28)).padStart(2, '0')
        const installmentInfo = getRecurringInstallmentInfo(subscription)
        const installmentText = installmentInfo ? ` (${installmentInfo.nextInstallment}/${installmentInfo.total})` : ''
        return {
          id: `sub-${subscription.id}-${currentMonth}`,
          accountId: subscription.accountId,
          amount: subscription.amount,
          date: `${currentMonth}-${dueDay}`,
          description: `${subscription.name}${installmentText} [tekrar:${subscription.id}:${currentMonth}]`,
          type: subscription.paymentType || 'abonelik',
          status: 1
        }
      })

    if (generatedTransactions.length > 0) {
      setData(prev => {
        const existingIds = new Set(prev.transactions.map(t => t.id))
        const additions = generatedTransactions.filter(t => {
          if (existingIds.has(t.id)) return false
          existingIds.add(t.id)
          return true
        })
        return additions.length ? { ...prev, transactions: [...prev.transactions, ...additions] } : prev
      })
    }
  }, [subscriptions, activeAccounts, currentMonth, data.transactions])






  const getMonthlyBreakdown = () => {
    const groups = {}
    const activeAccountIds = new Set(reportAccounts.map(account => account.id))
    activeTransactions.forEach(t => {
      // Keep period totals in the same account scope as Cash Flow. Transactions
      // belonging to a deactivated card remain in history, but must not inflate
      // the current period's spending total.
      if (t.status === 1 && activeAccountIds.has(t.accountId) && isExpenseTransaction(t)) {
        const monthKey = t.date.slice(0, 7)
        if (!groups[monthKey]) groups[monthKey] = 0
        groups[monthKey] += t.amount
      }
    })
    return Object.entries(groups)
      .map(([date, total]) => ({ date, total }))
      .sort((a, b) => b.date.localeCompare(a.date))
  }

  const monthlyBreakdown = getMonthlyBreakdown()

  const getIstanbulToday = () => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Istanbul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(new Date())
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]))
    return new Date(Number(values.year), Number(values.month) - 1, Number(values.day))
  }

  const addDays = (baseDate, days) => {
    const result = new Date(baseDate)
    result.setDate(result.getDate() + days)
    return result
  }

  const formatDateKey = (dateObj) => `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(dateObj.getDate()).padStart(2, '0')}`

  useEffect(() => {
    if (!cashFlowStartDate || !cashFlowEndDate) {
      const todayKey = formatDateKey(getIstanbulToday())
      const endKey = formatDateKey(addDays(getIstanbulToday(), 30))
      if (!cashFlowStartDate) setCashFlowStartDate(todayKey)
      if (!cashFlowEndDate) setCashFlowEndDate(endKey)
    }
  }, [cashFlowStartDate, cashFlowEndDate])

  useEffect(() => {
    if (cashFlowUser !== 'all' && !activeUsers.some(user => user.id === cashFlowUser)) {
      setCashFlowUser('all')
    }
  }, [activeUsers, cashFlowUser])

  const parseDateKey = (dateKey) => {
    const [year, month, day] = dateKey.split('-').map(Number)
    return new Date(year, month - 1, day)
  }

  const isDateBetween = (dateKey, startDate, endDate) => {
    return dateKey >= formatDateKey(startDate) && dateKey <= formatDateKey(endDate)
  }

  const getCashFlowAccountIds = (userId) => {
    if (userId === 'all') return reportAccounts.map(account => account.id)
    return reportAccounts.filter(account => account.userId === userId).map(account => account.id)
  }

  const getIncomeLogKey = (transaction) => {
    const descriptionKey = (getDisplayDescription(transaction.description) || '').trim().toLocaleLowerCase('tr-TR')
    return `${transaction.accountId || 'no-account'}::${descriptionKey}`
  }

  const isOneTimeIncome = (transaction) => isIncomeTransaction(transaction) && transaction?.description?.includes('[gelir:tek-seferlik]')

  const withIncomeFrequencyMarker = (description, frequency) => {
    const cleanDescription = getDisplayDescription(description)
    return frequency === 'one-time' ? `${cleanDescription} [gelir:tek-seferlik]` : cleanDescription
  }

  const getMonthEndKey = (monthKey) => {
    const [year, month] = monthKey.split('-').map(Number)
    return formatDateKey(new Date(year, month, 0))
  }

  const getEffectiveIncomeTransactionsForMonth = (monthKey, userId = 'all') => {
    const accountIds = getCashFlowAccountIds(userId)
    const monthEndKey = getMonthEndKey(monthKey)
    const incomeLogs = activeTransactions
      .filter(transaction => transaction.status === 1)
      .filter(isIncomeTransaction)
      .filter(transaction => !isOneTimeIncome(transaction))
      .filter(transaction => accountIds.includes(transaction.accountId))
      .sort((a, b) => {
        const dateCompare = a.date.localeCompare(b.date)
        if (dateCompare !== 0) return dateCompare
        return String(a.id).localeCompare(String(b.id))
      })

    const incomeLogsByKey = new Map()
    incomeLogs.forEach(transaction => {
      const key = getIncomeLogKey(transaction)
      if (!incomeLogsByKey.has(key)) incomeLogsByKey.set(key, [])
      incomeLogsByKey.get(key).push(transaction)
    })

    return Array.from(incomeLogsByKey.values()).map(logs => {
      const previousOrCurrentLogs = logs.filter(transaction => transaction.date && transaction.date <= monthEndKey)
      return previousOrCurrentLogs[previousOrCurrentLogs.length - 1] || logs[0]
    })
  }

  const saveTransactionsToSupabase = async (transactions) => {
    if (!isSupabaseConfigured || !profile?.family_id) return { ok: true }
    if (isLocalRuntime || profile.family_id === '11111111-1111-1111-1111-111111111111') return { ok: true }

    const payload = transactions.map(transaction => {
      const row = { ...toSnakeCase(transaction), family_id: profile.family_id }
      delete row.category
      delete row.source
      return row
    })

    const { error } = await supabase.from('transactions').upsert(payload)
    if (error) {
      console.error('Error saving transaction:', error)
      return { ok: false, message: error.message }
    }

    return { ok: true }
  }

  const saveTransactionToSupabase = transaction => saveTransactionsToSupabase([transaction])

  const openInstallmentRefund = (transaction, account) => {
    const displayDescription = getDisplayDescription(transaction.description)
    const key = installmentPurchaseKey(transaction, displayDescription)
    const cardTransactions = data.transactions.filter(item => item.accountId === account.id)
    const purchaseCents = Math.round(cardTransactions
      .filter(item => isInstallmentPurchase(item) && installmentPurchaseKey(item, getDisplayDescription(item.description)) === key)
      .reduce((sum, item) => sum + Number(item.amount), 0) * 100)
    const refundedCents = cardTransactions
      .filter(item => item.status !== 0 && isRefund(item) && item.description?.includes(`[iade:${key}]`))
      .reduce((sum, item) => sum + Math.round(-item.amount * 100), 0)
    setRefundPurchase({
      key,
      accountId: account.id,
      accountName: account.name,
      name: displayDescription.replace(installmentSuffix, '').trim() || refundCopy.purchase,
      remainingCents: Math.max(0, purchaseCents - refundedCents)
    })
  }

  const saveInstallmentRefund = async (purchase, schedule, refundId) => {
    const rows = schedule.map((item, index) => ({
      ...item,
      id: `refund-${refundId}-${index}`,
      accountId: purchase.accountId,
      description: `${refundCopy.refund} · ${purchase.name} [iade:${purchase.key}]${
        schedule.length > 1 ? ` (${index + 1}/${schedule.length})` : ''
      }`,
      type: 'refund',
      status: 1
    }))
    const result = await saveTransactionsToSupabase(rows)
    if (!result.ok) throw new Error(result.message)
    const rowIds = new Set(rows.map(item => item.id))
    setData(prev => ({ ...prev, transactions: [...prev.transactions.filter(item => !rowIds.has(item.id)), ...rows] }))
  }

  const softDeleteTransactionFromSupabase = async (transactionId) => {
    if (!isSupabaseConfigured || !profile?.family_id) return { ok: true }
    if (isLocalRuntime || profile.family_id === '11111111-1111-1111-1111-111111111111') return { ok: true }

    const { error } = await supabase
      .from('transactions')
      .update({ status: 0 })
      .eq('id', transactionId)
      .eq('family_id', profile.family_id)

    if (error) {
      console.error('Error deleting transaction:', error)
      return { ok: false, message: error.message }
    }

    return { ok: true }
  }

  const getRecurringOccurrencesForRange = (startDate, endDate, userId = 'all') => {
    const occurrences = []
    const cursor = new Date(startDate.getFullYear(), startDate.getMonth(), 1)
    const lastMonth = new Date(endDate.getFullYear(), endDate.getMonth(), 1)
    const accountIds = getCashFlowAccountIds(userId)

    while (cursor <= lastMonth) {
      const monthKey = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`

      subscriptions
        .filter(item => item.status !== 0)
        .filter(item => accountIds.includes(item.accountId))
        .forEach(item => {
          const createdAt = item.createdAt || item.created_at || formatDateKey(getIstanbulToday())
          const startMonthKey = String(createdAt).slice(0, 7)
          const endMonthKey = item.endDate || item.end_date ? String(item.endDate || item.end_date).slice(0, 7) : null
          if (monthKey < startMonthKey || (endMonthKey && monthKey > endMonthKey)) return

          const dueDay = Math.min(Math.max(Number(item.dueDay) || 15, 1), 28)
          const dateKey = `${monthKey}-${String(dueDay).padStart(2, '0')}`
          if (!isDateBetween(dateKey, startDate, endDate)) return

          const marker = `[tekrar:${item.id}:${monthKey}]`
          const alreadyGenerated = activeTransactions.some(t => t.status !== 0 && t.description?.includes(marker))
          if (alreadyGenerated) return

          occurrences.push({
            id: `recurring-${item.id}-${monthKey}`,
            date: dateKey,
            description: item.name,
            amount: item.amount,
            type: item.paymentType || 'subscription',
            category: inferTransactionCategory(item.name, item.paymentType || 'subscription'),
            accountId: item.accountId,
            source: 'recurring',
            planId: String(item.id)
          })
        })

      cursor.setMonth(cursor.getMonth() + 1)
    }

    return occurrences
  }

  const getIncomeOccurrencesForRange = (startDate, endDate, userId = 'all') => {
    const occurrences = []
    const cursor = new Date(startDate.getFullYear(), startDate.getMonth(), 1)
    const lastMonth = new Date(endDate.getFullYear(), endDate.getMonth(), 1)

    while (cursor <= lastMonth) {
      const monthKey = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`
      const monthlyIncomes = getEffectiveIncomeTransactionsForMonth(monthKey, userId)

      monthlyIncomes.forEach(item => {
        const monthStartKey = `${monthKey}-01`
        const dateKey = monthKey === formatDateKey(startDate).slice(0, 7) ? formatDateKey(startDate) : monthStartKey
        if (!isDateBetween(dateKey, startDate, endDate)) return

        occurrences.push({
          id: `income-${item.id}-${monthKey}`,
          date: dateKey,
          description: getDisplayDescription(item.description) || (language === 'en' ? 'Income' : 'Gelir'),
          amount: item.amount,
          type: 'gelir',
          category: 'income',
          accountId: item.accountId,
          source: 'monthly-income'
        })
      })

      cursor.setMonth(cursor.getMonth() + 1)
    }

    return occurrences
  }

  const getCashFlowForRange = (startDate, endDate, userId = 'all') => {
    const accountIds = getCashFlowAccountIds(userId)

    const realTransactions = activeTransactions
      .filter(t => t.status === 1)
      .filter(transaction => isExpenseTransaction(transaction) || isOneTimeIncome(transaction))
      .filter(t => accountIds.includes(t.accountId))
      .filter(t => isDateBetween(t.date, startDate, endDate))
      .map(t => ({
        id: t.id,
        date: t.date,
        description: getDisplayDescription(t.description) || (isIncomeTransaction(t) ? 'Gelir' : 'Gider'),
        amount: t.amount,
        type: t.type,
        category: getStoredTransactionCategory(t),
        accountId: t.accountId,
        source: 'transaction'
      }))

    const recurringOccurrences = getRecurringOccurrencesForRange(startDate, endDate, userId)
    const incomeOccurrences = getIncomeOccurrencesForRange(startDate, endDate, userId)
    const items = [...realTransactions, ...recurringOccurrences, ...incomeOccurrences].sort((a, b) => a.date.localeCompare(b.date))
    const income = items.filter(isIncomeTransaction).reduce((sum, item) => sum + item.amount, 0)
    const expenses = items.filter(isExpenseTransaction).reduce((sum, item) => sum + item.amount, 0)

    return {
      startDate,
      endDate,
      income,
      expenses,
      net: income - expenses,
      items
    }
  }

  const getCashFlowForDays = (days, userId = 'all') => {
    const startDate = getIstanbulToday()
    const endDate = addDays(startDate, days)
    return getCashFlowForRange(startDate, endDate, userId)
  }

  const setCashFlowMonth = (monthKey) => {
    const [year, month] = monthKey.split('-').map(Number)
    const start = new Date(year, month - 1, 1)
    const end = new Date(year, month, 0)
    setCashFlowStartDate(formatDateKey(start))
    setCashFlowEndDate(formatDateKey(end))
    setCashFlowMode('month')
    setShowCashFlowCustomDates(false)
  }

  const getUpcomingPayments = (days = 5) => {
    const today = getIstanbulToday()
    const endDate = addDays(today, days)

    return getRecurringOccurrencesForRange(today, endDate, 'all')
      .map(item => {
        const dueDate = parseDateKey(item.date)
        const daysLeft = Math.max(Math.round((dueDate - today) / (1000 * 60 * 60 * 24)), 0)
        const account = reportAccounts.find(acc => acc.id === item.accountId)
        const user = activeUsers.find(u => u.id === account?.userId)
        return { ...item, daysLeft, account, user }
      })
      .sort((a, b) => a.date.localeCompare(b.date))
  }

  const upcomingPayments = getUpcomingPayments(5)

  const cashFlowWindows = [
    { key: 'short', label: 'Kısa Vade', days: 7 },
    { key: 'medium', label: 'Orta Vade', days: 30 },
    { key: 'long', label: 'Uzun Vade', days: 90 }
  ].map(item => ({ ...item, ...getCashFlowForDays(item.days, cashFlowUser) }))

  const cashFlowSelectedRange = (() => {
    const start = cashFlowStartDate ? parseDateKey(cashFlowStartDate) : getIstanbulToday()
    const end = cashFlowEndDate ? parseDateKey(cashFlowEndDate) : addDays(start, 30)
    const normalizedStart = start <= end ? start : end
    const normalizedEnd = start <= end ? end : start
    return getCashFlowForRange(normalizedStart, normalizedEnd, cashFlowUser)
  })()

  const getDebtByUser = (userId) => {
    const userAccountIds = activeAccounts.filter(acc => acc.userId === userId).map(acc => acc.id)
    return activeTransactions
      .filter(t => userAccountIds.includes(t.accountId))
      .filter(isExpenseTransaction)
      .reduce((acc, curr) => acc + curr.amount, 0)
  }

  const handleUserChange = (uId) => {
    setNewUser(uId)
    const userAccs = activeAccounts.filter(a => a.userId === uId)
    if (userAccs.length > 0) setNewAccount(userAccs[0].id)
  }

  const handleSubscriptionUserChange = (uId) => {
    setSubscriptionUser(uId)
    const userAccs = activeAccounts.filter(a => a.userId === uId)
    if (userAccs.length > 0) setSubscriptionAccount(userAccs[0].id)
  }

  const resetSubscriptionForm = () => {
    setEditingSubscription(null)
    setSubscriptionName('')
    setSubscriptionAmount('')
    setSubscriptionPaymentType('subscription')
    setSubscriptionTotalInstallments('')
    setSubscriptionPaidInstallments('')
    setSubscriptionDueDay('15')
  }

  const closeSubscriptionModal = () => {
    if (currentView === 'paymentCalendar' && calendarPaymentSave.current) return
    setShowSubscriptionModal(false)
    resetSubscriptionForm()
  }

  const handleEditSubscription = (payment) => {
    setEditingSubscription(payment)
    setSubscriptionName(payment.name || '')
    setSubscriptionAmount(String(payment.amount ?? ''))
    setSubscriptionUser(payment.userId || '')
    setSubscriptionAccount(payment.accountId || '')
    setSubscriptionPaymentType(normalizeRecurringPaymentType(payment.paymentType))
    setSubscriptionTotalInstallments(payment.totalInstallments == null ? '' : String(payment.totalInstallments))
    setSubscriptionPaidInstallments(payment.paidInstallments == null ? '' : String(payment.paidInstallments))
    setSubscriptionDueDay(String(payment.dueDay || 15))
  }

  const handleAddSubscription = async (e) => {
    e.preventDefault()

    const amountVal = parseMoneyInput(subscriptionAmount)
    if (!subscriptionName.trim()) {
      alert("Lütfen abonelik adı giriniz.")
      return
    }
    if (isNaN(amountVal) || amountVal <= 0) {
      alert("Geçerli bir abonelik tutarı giriniz.")
      return
    }
    if (!subscriptionAccount) {
      alert("Lütfen aboneliğin yazılacağı hesap/kart seçiniz.")
      return
    }

    const totalInstallments = parseInt(subscriptionTotalInstallments, 10)
    const paidInstallments = parseInt(subscriptionPaidInstallments || '0', 10)
    if (subscriptionPaymentType === 'debt' && (!totalInstallments || totalInstallments <= 0)) {
      alert("Kredi/borç için toplam taksit sayısı giriniz.")
      return
    }
    if (subscriptionPaymentType === 'debt' && paidInstallments > totalInstallments) {
      alert("Ödenen taksit toplam taksitten büyük olamaz.")
      return
    }

    const isEditingSubscription = Boolean(editingSubscription)
    const payment = {
      ...editingSubscription,
      id: editingSubscription?.id || Date.now().toString(),
      createdAt: editingSubscription?.createdAt || editingSubscription?.created_at || new Date().toISOString(),
      name: subscriptionName.trim(),
      amount: amountVal,
      userId: currentView === 'paymentCalendar'
        ? activeAccounts.find(account => account.id === subscriptionAccount)?.userId
        : subscriptionUser,
      accountId: subscriptionAccount,
      paymentType: subscriptionPaymentType,
      totalInstallments: subscriptionPaymentType === 'debt' ? totalInstallments : null,
      paidInstallments: subscriptionPaymentType === 'debt' ? paidInstallments : null,
      dueDay: Math.min(Math.max(parseInt(subscriptionDueDay, 10) || 15, 1), 28),
      status: editingSubscription?.status ?? 1
    }

    const savedToSupabase = await saveRecurringPaymentToSupabase(payment)
    if (!savedToSupabase.ok) {
      if (currentView === 'paymentCalendar') {
        alert(paymentCalendarCopy.saveError)
        return
      }
      if (isLocalRuntime || profile?.family_id === '11111111-1111-1111-1111-111111111111') {
        setSubscriptions(prev => [...prev.filter(item => item.id !== payment.id), payment])
        setSubscriptionName('')
        setSubscriptionAmount('')
        setSubscriptionTotalInstallments('')
        setSubscriptionPaidInstallments('')
        setSubscriptionDueDay('15')
        setEditingSubscription(null)
        setSuccessMessage('Yerelde kaydedildi. Supabase RLS nedeniyle DB kaydi atlanmis olabilir.')
        setShowSuccessModal(true)
        return
      }
      const rlsHint = savedToSupabase.code === '42501'
        ? ' recurring_payments tablo yetkisi/RLS policy eksik görünüyor.'
        : ''
      alert(`Kayıt DB'ye yazılamadı.${rlsHint} Hata: ${savedToSupabase.message || 'Bilinmeyen Supabase hatası'}`)
      return
    }

    setSubscriptions(prev => [...prev.filter(item => item.id !== payment.id), payment])
    setSubscriptionName('')
    setSubscriptionAmount('')
    setSubscriptionTotalInstallments('')
    setSubscriptionPaidInstallments('')
    setSubscriptionDueDay('15')
    setEditingSubscription(null)
    if (currentView === 'paymentCalendar') {
      if (!showCalendarPlanList) setShowSubscriptionModal(false)
      return
    }
    setSuccessMessage(isEditingSubscription ? 'Kart ve ödeme bilgileri güncellendi.' : 'Tekrarlayan ödeme kaydedildi. Günü gelince harcamalara otomatik eklenecek.')
    setShowSuccessModal(true)
  }

  const handleDeleteSubscription = async (subscriptionId) => {
    await deleteRecurringPaymentFromSupabase(subscriptionId)
    setSubscriptions(prev => prev.map(item => item.id === subscriptionId ? { ...item, status: 0 } : item))
  }

  const handleEditTransaction = (t) => {
    if (isIncomeTransaction(t)) {
      const acc = activeAccounts.find(a => a.id === t.accountId)
      setEditingTransaction(t)
      setIncomeAmount(t.amount.toString())
      setIncomeDescription(getDisplayDescription(t.description))
      const isOneTime = isOneTimeIncome(t)
      setIncomeDate(isOneTime ? (t.date || formatDateKey(getIstanbulToday())) : formatDateKey(getIstanbulToday()))
      setIncomeFrequency(isOneTime ? 'one-time' : 'monthly')
      setIncomeAccount(t.accountId)
      if (acc) setIncomeUser(acc.userId)
      setShowIncomeModal(true)
      return
    }

    setEditingTransaction(t)
    setAmount(t.amount.toString())
    const cleanDescription = getDisplayDescription(t.description).replace(/ \(\d+\/\d+\)$/, '').replace(/ \(\d+ Taksit\)$/, '')
    setDescription(cleanDescription) // Strip installment info for pure edit if possible, or just strict edit
    setTransactionCategory(getStoredTransactionCategory(t))
    setCategoryTouched(Boolean(t.category))
    // Date: t.date is YYYY-MM-DD
    setDate(t.date)
    setNewAccount(t.accountId)
    // Find user for this account
    const acc = activeAccounts.find(a => a.id === t.accountId)
    if (acc) setNewUser(acc.userId)

    // Installment handling is tricky on edit. For MVP, let's treat it as a flat update of THAT specific transaction/installment.
    // Or block editing installment properties?
    // Let's allow editing amount/date/desc/account.
    setIsInstallment(false) // editing single item usually
    setTransactionStep(1)
    setShowAddModal(true)
  }

  useEffect(() => {
    if (!showIncomeModal || !editingTransaction || !isIncomeTransaction(editingTransaction)) return

    requestAnimationFrame(() => {
      incomeModalScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
      incomeAmountInputRef.current?.focus()
    })
  }, [editingTransaction, showIncomeModal])

  const getInstallmentPlanTransactions = (transaction) => {
    const groupMatch = transaction.description?.match(/\[taksit:([^\]]+)\]/)
    if (groupMatch) {
      return activeTransactions.filter(item => item.description?.includes(`[taksit:${groupMatch[1]}]`))
    }

    const installmentMatch = transaction.description?.match(/\((\d+)\/(\d+)\)\s*$/)
    if (!installmentMatch) return [transaction]

    const normalizedDescription = getDisplayDescription(transaction.description).replace(/\s*\(\d+\/\d+\)\s*$/, '').trim()
    const totalInstallments = installmentMatch[2]
    return activeTransactions.filter(item => (
      item.type === 'taksitli' &&
      item.accountId === transaction.accountId &&
      item.amount === transaction.amount &&
      item.description?.match(new RegExp(`\\(\\d+\\/${totalInstallments}\\)\\s*$`)) &&
      getDisplayDescription(item.description).replace(/\s*\(\d+\/\d+\)\s*$/, '').trim() === normalizedDescription
    ))
  }

  const dismissTransactionDelete = () => {
    setShowDeleteConfirmModal(false)
    setTransactionToDelete(null)
    setInstallmentDeleteChoice(null)
  }

  const handleDeleteTransaction = (id) => {
    const transaction = activeTransactions.find(item => item.id === id)
    if (transaction?.type === 'taksitli') {
      const relatedTransactions = getInstallmentPlanTransactions(transaction)
      if (relatedTransactions.length > 1) {
        setInstallmentDeleteChoice({ transactionId: id, relatedIds: relatedTransactions.map(item => item.id) })
        return
      }
    }

    setTransactionToDelete(id)
    setShowDeleteConfirmModal(true)
  }

  const closeIncomeModal = () => {
    setShowIncomeModal(false)
    setEditingTransaction(null)
    setIncomeDate(formatDateKey(getIstanbulToday()))
    setIncomeFrequency('monthly')
    if (showDeleteConfirmModal) {
      setShowDeleteConfirmModal(false)
      setTransactionToDelete(null)
    }
  }

  const deleteTransactions = async (transactionIds) => {
    const results = await Promise.all(transactionIds.map(softDeleteTransactionFromSupabase))
    const failedDelete = results.find(result => !result.ok)
    if (failedDelete) {
      alert(`İşlem silinemedi: ${failedDelete.message || 'Bilinmeyen hata'}`)
      return
    }

    const idsToDelete = new Set(transactionIds)
    setData(prev => ({
      ...prev,
      transactions: prev.transactions.map(transaction => idsToDelete.has(transaction.id) ? { ...transaction, status: 0 } : transaction)
    }))
    dismissTransactionDelete()
  }

  const confirmDeleteTransaction = async () => {
    if (transactionToDelete) await deleteTransactions([transactionToDelete])
  }

  const confirmInstallmentDeleteChoice = async (deleteWholePlan) => {
    if (!installmentDeleteChoice) return
    const transactionIds = deleteWholePlan
      ? installmentDeleteChoice.relatedIds
      : [installmentDeleteChoice.transactionId]
    await deleteTransactions(transactionIds)
  }

  const handleDeleteTransaction_Manual = (id) => {
    setData(prev => ({
      ...prev,
      transactions: prev.transactions.map(t => t.id === id ? { ...t, status: 0 } : t)
    }))
  }

  const handleUpdateTransaction_Manual = (updated) => {
    setData(prev => ({
      ...prev,
      transactions: prev.transactions.map(t => t.id === updated.id ? updated : t)
    }))
  }

  const getExtractTransactions = () => {
    const monthIncomeTransactions = getEffectiveIncomeTransactionsForMonth(extractMonth, extractFilterUser ?? 'all')
      .map(item => ({
        ...item,
        id: `income-statement-${item.id}-${extractMonth}`,
        date: `${extractMonth}-01`,
        description: getDisplayDescription(item.description) || (language === 'en' ? 'Income' : 'Gelir'),
        source: 'monthly-income'
      }))

    const oneTimeIncomeTransactions = activeTransactions
      .filter(isOneTimeIncome)
      .filter(transaction => transaction.status === 1)
      .filter(transaction => transaction.date?.startsWith(extractMonth))
      .filter(transaction => extractFilterUser === null || activeAccounts.find(account => account.id === transaction.accountId)?.userId === extractFilterUser)

    const monthExpenseTransactions = activeTransactions
      .filter(t => {
        const matchesUser = extractFilterUser === null || reportAccounts.find(a => a.id === t.accountId)?.userId === extractFilterUser;
        const isMevcutAy = t.date.startsWith(extractMonth);
        const isStatus1 = t.status === 1;
        return matchesUser && isMevcutAy && isStatus1 && isExpenseTransaction(t);
      })

    return [...monthExpenseTransactions, ...monthIncomeTransactions, ...oneTimeIncomeTransactions]
      .sort((a, b) => new Date(b.date) - new Date(a.date));
  }

  const getExtractMonthOptions = () => {
    const months = new Set([currentMonth, getPreviousMonthKey()])
    activeTransactions
      .filter(transaction => transaction.status === 1)
      .forEach(transaction => {
        const monthKey = transaction.date?.slice(0, 7)
        if (monthKey && (monthKey < currentMonth || isRefund(transaction))) months.add(monthKey)
      })

    return Array.from(months).sort((a, b) => b.localeCompare(a))
  }

  const getMonthlyReport = () => {
    const transactions = getExtractTransactions()
    const income = transactions.filter(isIncomeTransaction).reduce((sum, item) => sum + item.amount, 0)
    const expenses = transactions.filter(isExpenseTransaction).reduce((sum, item) => sum + item.amount, 0)
    const recurringExpenses = transactions
      .filter(item => getRecurringTransactionLabel(item.type))
      .filter(isExpenseTransaction)
      .reduce((sum, item) => sum + item.amount, 0)
    const net = income - expenses

    const userBreakdown = activeUsers
      .map(user => {
        const accountIds = reportAccounts.filter(account => account.userId === user.id).map(account => account.id)
        const total = transactions
          .filter(item => accountIds.includes(item.accountId))
          .filter(isExpenseTransaction)
          .reduce((sum, item) => sum + item.amount, 0)
        return { user, total }
      })
      .filter(item => extractFilterUser === null || item.user.id === extractFilterUser)
      .filter(item => item.total > 0)
      .sort((a, b) => b.total - a.total)

    const topTransactions = transactions
      .filter(isExpenseTransaction)
      .filter(item => !isRefund(item))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5)

    return { transactions, income, expenses, recurringExpenses, net, userBreakdown, topTransactions }
  }

  const monthlyReport = getMonthlyReport()
  const saveCash = async (owner, amount, description, { entry, adjustment, token }) => {
    const period = adjustment ? extractMonth : extractMonth + '/' + token
    const id = entry?.id ?? ['cash', profile?.family_id || 'local', period, owner].join(':')
    const today = formatDateKey(getIstanbulToday())
    const row = {
      id, accountId: null, type: 'cash', description: description.trim() || 'Nakit gider',
      date: entry?.date ?? (extractMonth === today.slice(0, 7) ? today : getMonthEndKey(extractMonth)),
      amount, status: amount > 0 ? 1 : 0
    }
    const result = await saveTransactionToSupabase(row)
    if (!result.ok) throw new Error(result.message)
    setData(prev => ({ ...prev, transactions: [...prev.transactions.filter(t => t.id !== id), row] }))
  }
  const purchaseExpenses = monthlyReport.transactions.filter(item =>
    item.type !== 'cash' && !isRefund(item) && isExpenseTransaction(item) && !getRecurringTransactionLabel(item.type) &&
    !/\[(?:tekrar|abonelik):/.test(item.description || '')
  ).sort((a, b) => b.amount - a.amount)
  const oneOffExpenses = purchaseExpenses.filter(item => !isInstallmentPurchase(item))
  const monthInstallments = purchaseExpenses.filter(isInstallmentPurchase)
  const installmentTotal = monthInstallments.reduce((sum, item) => sum + item.amount, 0)
  const oneOffTotal = oneOffExpenses.reduce((sum, item) => sum + item.amount, 0)
  const renderStatementOwner = (accountId) => {
    if (extractFilterUser !== null) return null
    const account = activeAccounts.find(item => item.id === accountId)
    const owner = activeUsers.find(user => user.id === account?.userId)
    return owner?.name && <small className="ml-2 text-gray-500 dark:text-gray-400">{owner.name}</small>
  }
  const extractMonthOptions = getExtractMonthOptions()

  const handleShareWhatsApp = () => {
    const filteredTransactions = getExtractTransactions();

    if (filteredTransactions.length === 0) {
      alert("Paylaşılacak işlem bulunamadı.");
      return;
    }

    const monthLabel = dateLabel(extractMonth + '-01', { month: 'long', year: 'numeric' });
    const userLabel = extractFilterUser ? activeUsers.find(u => u.id === extractFilterUser)?.name : t.all;
    const totalAmount = filteredTransactions.reduce((acc, curr) => acc + getSignedTransactionAmount(curr), 0);

    let message = `*AIEkonomi - İşlem Ekstresi*\n`;
    message += `📅 Dönem: ${monthLabel}\n`;
    message += `👤 Kişi: ${userLabel}\n`;
    message += `--------------------------------\n\n`;

    filteredTransactions.forEach(t => {
      const date = dateLabel(t.date, { day: '2-digit', month: '2-digit' });
      const amount = formatTransactionAmount(t);
      const acc = reportAccounts.find(a => a.id === t.accountId)?.name || 'Bilinmiyor';
      message += `▫️ *${date}* | ${amount}\n`;
      message += `   ${getDisplayDescription(t.description)} (${acc})\n\n`;
    });

    message += `--------------------------------\n`;
    message += `💰 *TOPLAM: ${money(totalAmount)}*`;

    const encodedMessage = encodeURIComponent(message);
    const whatsappUrl = `https://wa.me/?text=${encodedMessage}`;
    window.open(whatsappUrl, '_blank');
  };

  const handleSubmit = (e) => {
    e.preventDefault()

    if (!amount) {
      alert("Lütfen bir tutar giriniz.")
      setTransactionStep(1)
      return
    }

    if (!description) {
      alert("Lütfen bir açıklama giriniz.")
      return
    }

    if (!newAccount) {
      alert("Lütfen bir hesap/kart seçiniz.")
      return
    }

    // Turkish locale specific parsing: verify thousands separator vs decimal
    // If input has dot but no comma, and dot is used as thousands separator in TR:
    // Ideally rely on valid input, but to be safe:
    // Remove all dots (thousands) then replace comma with dot (decimal)
    // But be careful if user uses dot as decimal (foreign habit).
    // Given the issues, standardizing to: remove all dots, replace comma with dot logic MIGHT be risky if someone types 10.5 for 10.50
    // Best approach for now: replace comma with dot.
    // If result is small (e.g. 3) and string had dot (3.000), maybe multiply by 1000? No that's magic.
    // Let's stick to standard but add preview so user sees what's happening.

    // Better parsing: 
    const enteredAmountVal = parseMoneyInput(amount)
    if (isNaN(enteredAmountVal) || enteredAmountVal <= 0) {
      alert("Geçerli bir tutar giriniz.");
      return;
    }

    const shouldCreateInstallments = isInstallment

    if (shouldCreateInstallments && (!installmentCount || installmentCount <= 0)) {
      alert("Geçerli bir taksit sayısı giriniz.");
      return;
    }

    const installmentAmountVal = isInstallment && installmentAmountMode === 'monthly'
      ? enteredAmountVal
      : enteredAmountVal / installmentCount
    const totalAmountVal = isInstallment && installmentAmountMode === 'monthly'
      ? enteredAmountVal * installmentCount
      : enteredAmountVal
    const amountVal = isInstallment ? totalAmountVal : enteredAmountVal
    const createInstallmentTransactions = () => {
      const transactionsToAdd = []
      const [year, month, day] = date.split('-').map(Number)
      const baseId = Date.now().toString()

      for (let index = 0; index < installmentCount; index++) {
        const installmentDate = new Date(Date.UTC(year, month + index, 0))
        installmentDate.setUTCDate(Math.min(day, installmentDate.getUTCDate()))
        transactionsToAdd.push({
          id: `${baseId}-${index}`,
          accountId: newAccount,
          amount: installmentAmountVal,
          date: installmentDate.toISOString().slice(0, 10),
          description: `${withCategoryMarker(description, transactionCategory)} [taksit:${baseId}] (${index + 1}/${installmentCount})`,
          type: 'taksitli',
          category: transactionCategory || inferTransactionCategory(description),
          status: 1
        })
      }

      return transactionsToAdd
    }

    if (editingTransaction) {
      const installmentMarker = editingTransaction.description?.match(/\[taksit:[^\]]+\]/)?.[0]
      const installmentSequence = editingTransaction.description?.match(installmentSuffix)?.[0].trim()
      const updatedDescription = [withCategoryMarker(description, transactionCategory), installmentMarker, installmentSequence].filter(Boolean).join(' ')
      setData(prev => ({
        ...prev,
        transactions: shouldCreateInstallments
          ? prev.transactions.flatMap(transaction => transaction.id === editingTransaction.id ? createInstallmentTransactions() : transaction)
          : prev.transactions.map(transaction => transaction.id === editingTransaction.id ? {
              ...transaction,
              amount: amountVal,
              date,
              description: updatedDescription,
              accountId: newAccount,
              category: transactionCategory || inferTransactionCategory(description)
            } : transaction)
      }))
      setEditingTransaction(null)
    } else {
      // Add New
      const newTransaction = {
        id: Date.now().toString(),
        accountId: newAccount,
        amount: amountVal,
        date: date,
        description: withCategoryMarker(description, transactionCategory),
        type: isInstallment ? 'taksitli' : 'tek cekim',
        category: transactionCategory || inferTransactionCategory(description),
        status: 1
      }

      if (shouldCreateInstallments) {
        const transactionsToAdd = createInstallmentTransactions()

        setData(prevData => ({
          ...prevData,
          transactions: [...prevData.transactions, ...transactionsToAdd]
        }));
      } else {
        setData(prevData => ({
          ...prevData,
          transactions: [...prevData.transactions, newTransaction]
        }));
      }
    }

    // Reset form
    setAmount('')
    setDescription('')
    setTransactionCategory('other')
    setCategoryTouched(false)
    setDate(new Date().toISOString().split('T')[0])
    setIsInstallment(false)
    setInstallmentAmountMode('total')
    setInstallmentCount(3)
    setTransactionStep(1)
    setShowAddModal(false)

    // Show success notification
    if (editingTransaction && !shouldCreateInstallments) {
      setSuccessMessage('İşlem başarıyla güncellendi.')
    } else if (shouldCreateInstallments) {
      setSuccessMessage(`${installmentCount} taksitli işlem başarıyla kaydedildi.`)
    } else {
      setSuccessMessage('İşlem başarıyla kaydedildi.')
    }
    setShowSuccessModal(true)
  }

  const handleIncomeUserChange = (uId) => {
    setIncomeUser(uId)
    const userAccs = activeAccounts.filter(a => a.userId === uId)
    if (userAccs.length > 0) setIncomeAccount(userAccs[0].id)
  }

  const handleAddIncome = async (e) => {
    e.preventDefault()

    const amountVal = parseMoneyInput(incomeAmount)
    if (isNaN(amountVal) || amountVal <= 0) {
      alert("Gecerli bir gelir tutari giriniz.")
      return
    }
    if (!incomeDescription.trim()) {
      alert("Lutfen gelir aciklamasi giriniz.")
      return
    }
    if (!incomeAccount) {
      alert("Lutfen gelirin yazilacagi hesap seciniz.")
      return
    }
    if (!incomeDate) {
      alert(language === 'en' ? 'Please select an income date.' : 'Lutfen gelir tarihini seciniz.')
      return
    }

    const shouldCreateNewIncomePeriod = Boolean(editingTransaction && isIncomeTransaction(editingTransaction) && incomeFrequency === 'monthly')

    if (editingTransaction && isIncomeTransaction(editingTransaction) && !shouldCreateNewIncomePeriod) {
      const updatedIncome = {
        ...editingTransaction,
        accountId: incomeAccount,
        amount: amountVal,
        date: incomeDate,
        description: withIncomeFrequencyMarker(incomeDescription, incomeFrequency),
        type: 'gelir',
        status: editingTransaction.status ?? 1
      }
      const saved = await saveTransactionToSupabase(updatedIncome)
      if (!saved.ok) {
        alert(`Gelir kaydedilemedi: ${saved.message || 'Bilinmeyen hata'}`)
        return
      }
      setData(prev => ({
        ...prev,
        transactions: prev.transactions.map(t => t.id === editingTransaction.id ? updatedIncome : t)
      }))
    } else {
      const newIncome = {
        id: `income-${Date.now()}`,
        accountId: incomeAccount,
        amount: amountVal,
        date: incomeDate,
        description: withIncomeFrequencyMarker(incomeDescription, incomeFrequency),
        type: 'gelir',
        status: 1
      }

      const saved = await saveTransactionToSupabase(newIncome)
      if (!saved.ok) {
        alert(`Gelir kaydedilemedi: ${saved.message || 'Bilinmeyen hata'}`)
        return
      }

      setData(prev => ({
        ...prev,
        transactions: [...prev.transactions, newIncome]
      }))
    }

    setIncomeAmount('')
    setIncomeDescription('')
    setIncomeDate(formatDateKey(getIstanbulToday()))
    setIncomeFrequency('monthly')
    setEditingTransaction(null)
    setShowIncomeModal(false)
    setSuccessMessage(shouldCreateNewIncomePeriod ? 'Yeni maaş dönemi seçilen tarihten itibaren uygulandı.' : editingTransaction ? 'Gelir basariyla guncellendi.' : 'Gelir basariyla kaydedildi.')
    setShowSuccessModal(true)
  }

  const renderIncomeModal = () => {
    if (!showIncomeModal) return null

    const selectableAccounts = activeAccounts.filter(a => a.userId === incomeUser)
    const incomeTransactions = activeTransactions
      .filter(isIncomeTransaction)
      .sort((a, b) => {
        const dateCompare = b.date.localeCompare(a.date)
        if (dateCompare !== 0) return dateCompare
        return String(b.createdAt || b.id).localeCompare(String(a.createdAt || a.id))
      })
    const incomeGroups = []
    const monthlyIncomeGroups = new Map()
    const getIncomeDisplayHistoryKey = (transaction) => {
      const account = activeAccounts.find(item => item.id === transaction.accountId)
      const descriptionKey = (getDisplayDescription(transaction.description) || '').trim().toLocaleLowerCase('tr-TR')
      return `${account?.userId || transaction.accountId || 'no-owner'}::${descriptionKey}`
    }

    incomeTransactions.forEach(transaction => {
      if (isOneTimeIncome(transaction)) {
        incomeGroups.push({ key: `one-time-${transaction.id}`, current: transaction, history: [], isOneTime: true })
        return
      }

      const key = getIncomeDisplayHistoryKey(transaction)
      const existingGroup = monthlyIncomeGroups.get(key)
      if (existingGroup) {
        existingGroup.history.push(transaction)
      } else {
        const group = { key, current: transaction, history: [], isOneTime: false }
        monthlyIncomeGroups.set(key, group)
        incomeGroups.push(group)
      }
    })
    const pendingIncomeDelete = activeTransactions.find(item => item.id === transactionToDelete && isIncomeTransaction(item))

    return (
      <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center pointer-events-none overflow-x-hidden">
        <div className="fixed inset-0 bg-gray-900/40 backdrop-blur-md pointer-events-auto transition-opacity" onClick={closeIncomeModal}></div>
        <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full sm:w-[420px] h-[90dvh] max-h-[800px] rounded-t-[40px] sm:rounded-[40px] p-6 sm:p-8 relative z-10 animate-slide-up shadow-2xl flex flex-col pointer-events-auto border border-white/50 dark:border-slate-800/50 transition-colors overflow-x-hidden">
          <div className="w-16 h-1.5 bg-gray-300/50 rounded-full mx-auto mb-8 sm:hidden"></div>
          <div className="flex justify-between items-center mb-6">
            <div>
              <h3 className="text-2xl font-black text-gray-800 dark:text-white tracking-tight transition-colors">{editingTransaction && isIncomeTransaction(editingTransaction) ? t.editIncome : t.incomeEntry}</h3>
              <p className="text-sm text-gray-500 font-medium">{t.incomeSub}</p>
            </div>
            <button onClick={closeIncomeModal} className="w-10 h-10 rounded-full bg-gray-50 dark:bg-slate-800 flex items-center justify-center text-gray-400 font-bold text-xl hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors">x</button>
          </div>

          <div ref={incomeModalScrollRef} className="overflow-y-auto overflow-x-hidden custom-scrollbar pr-1 min-w-0">
          <form onSubmit={handleAddIncome} className="space-y-4 mb-6">
            <div>
              <label className="block text-xs font-bold text-gray-400 mb-2 uppercase tracking-wide pl-2">{t.incomeAmount}</label>
              <input ref={incomeAmountInputRef} type="number" inputMode="decimal" step="0.01" className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 focus:ring-2 focus:ring-green-500/20 focus:border-green-500 outline-none transition-all" placeholder="0" value={incomeAmount} onChange={e => setIncomeAmount(e.target.value)} autoFocus />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-400 mb-2 uppercase tracking-wide pl-2">{t.description}</label>
              <input type="text" className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 focus:ring-2 focus:ring-green-500/20 focus:border-green-500 outline-none transition-all" placeholder={language === 'en' ? 'Salary, bonus, side income...' : 'Maaş, prim, ek gelir...'} value={incomeDescription} onChange={e => setIncomeDescription(e.target.value)} />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-400 mb-2 uppercase tracking-wide pl-2">{t.date}</label>
              <input
                type="date"
                className="block w-full min-w-0 max-w-full box-border p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white text-base font-bold rounded-2xl border border-gray-200 dark:border-slate-700 focus:ring-2 focus:ring-green-500/20 focus:border-green-500 outline-none transition-all appearance-none [&::-webkit-date-and-time-value]:text-left [&::-webkit-date-and-time-value]:min-w-0"
                value={incomeDate}
                onChange={e => setIncomeDate(e.target.value)}
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-400 mb-2 uppercase tracking-wide pl-2">{language === 'en' ? 'Income type' : 'Gelir türü'}</label>
              <div className="bg-gray-100/50 dark:bg-slate-800 p-1.5 rounded-2xl grid grid-cols-2 gap-1 border border-gray-100 dark:border-slate-700">
                <button type="button" onClick={() => setIncomeFrequency('monthly')} className={`py-3 px-2 rounded-xl text-xs font-black transition-all ${incomeFrequency === 'monthly' ? 'bg-white dark:bg-slate-700 text-green-600 dark:text-green-400 shadow-sm' : 'text-gray-400'}`}>
                  {language === 'en' ? 'Monthly regular' : 'Aylık düzenli'}
                </button>
                <button type="button" onClick={() => setIncomeFrequency('one-time')} className={`py-3 px-2 rounded-xl text-xs font-black transition-all ${incomeFrequency === 'one-time' ? 'bg-white dark:bg-slate-700 text-green-600 dark:text-green-400 shadow-sm' : 'text-gray-400'}`}>
                  {language === 'en' ? 'This month only' : 'Sadece bu ay'}
                </button>
              </div>
            </div>

            <div className="bg-gray-100/50 dark:bg-slate-800 p-1.5 rounded-2xl flex flex-wrap gap-1 border border-gray-100 dark:border-slate-700 transition-colors">
              {authorizedUsers.map(u => (
                <button key={u.id} type="button" onClick={() => handleIncomeUserChange(u.id)} className={`flex-1 py-3 rounded-xl text-sm font-bold transition-all duration-300 ${incomeUser === u.id ? 'bg-white dark:bg-slate-700 text-green-600 dark:text-green-400 shadow-sm scale-[1.02]' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'}`}>{u.name}</button>
              ))}
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-400 mb-2 uppercase tracking-wide pl-2">{t.account}</label>
              <select className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 appearance-none focus:ring-2 focus:ring-green-500/20 focus:border-green-500 outline-none transition-all cursor-pointer" value={incomeAccount} onChange={e => setIncomeAccount(e.target.value)}>
                {selectableAccounts.length === 0 && <option value="">{language === 'en' ? 'Add an account first' : 'Önce hesap ekleyin'}</option>}
                {selectableAccounts.map(acc => (
                  <option key={acc.id} value={acc.id}>{acc.name}</option>
                ))}
              </select>
            </div>

            <button type="submit" className="w-full bg-green-600 text-white py-4 rounded-2xl font-bold shadow-xl shadow-green-200 dark:shadow-green-900/30 active:scale-[0.98] transition-all hover:bg-green-700 flex items-center justify-center gap-2">
              {editingTransaction && incomeFrequency === 'monthly' ? <Calendar size={18} /> : <Plus size={18} />}
              <span>{editingTransaction && incomeFrequency === 'monthly' ? (language === 'en' ? 'Apply from this date' : 'Bu tarihten itibaren uygula') : editingTransaction && isIncomeTransaction(editingTransaction) ? t.incomeUpdate : t.incomeSave}</span>
            </button>
          </form>

            <div className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h4 className="text-xs font-black uppercase tracking-widest text-gray-400">{t.incomes}</h4>
                <span className="text-[10px] font-bold text-gray-400">{incomeGroups.length} {t.record}</span>
              </div>
              {incomeGroups.map(group => {
                const item = group.current
                const account = activeAccounts.find(acc => acc.id === item.accountId)
                const user = activeUsers.find(u => u.id === account?.userId)
                const isHistoryExpanded = expandedIncomeHistoryKeys.includes(group.key)
                return (
                  <div key={group.key} className="bg-green-50/70 dark:bg-green-900/20 rounded-2xl p-4 border border-green-100 dark:border-green-900/30">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-black text-gray-800 dark:text-white truncate">{getDisplayDescription(item.description) || t.income}</p>
                        <p className="text-[11px] font-bold text-gray-400">
                          {user?.name || t.general} - {account?.name || t.noAccount} - {group.isOneTime ? (language === 'en' ? 'One-time income' : 'Tek seferlik gelir') : (language === 'en' ? 'Monthly income' : 'Aylık gelir')}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-sm font-black text-green-600 dark:text-green-400">{money(item.amount)}</span>
                        <button type="button" onClick={() => handleEditTransaction(item)} className="w-9 h-9 rounded-xl bg-white dark:bg-slate-800 text-green-600 dark:text-green-300 flex items-center justify-center hover:bg-green-100 dark:hover:bg-green-900/30 transition-colors">
                          <Edit2 size={16} />
                        </button>
                        <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); handleDeleteTransaction(item.id); }} className="w-9 h-9 rounded-xl bg-red-50 dark:bg-red-900/20 text-red-500 flex items-center justify-center hover:bg-red-100 dark:hover:bg-red-900/30 transition-colors">
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                    {!group.isOneTime && group.history.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-green-100 dark:border-green-900/30">
                        <button
                          type="button"
                          onClick={() => setExpandedIncomeHistoryKeys(previous => previous.includes(group.key) ? previous.filter(key => key !== group.key) : [...previous, group.key])}
                          aria-label={language === 'en' ? 'Show salary history' : 'Maaş geçmişini göster'}
                          title={language === 'en' ? 'Salary history' : 'Maaş geçmişi'}
                          className="ml-auto flex w-8 h-8 items-center justify-center rounded-lg bg-white/80 dark:bg-slate-800 text-green-700 dark:text-green-300 hover:bg-green-100 dark:hover:bg-green-900/30 transition-colors"
                        >
                          {isHistoryExpanded ? <ChevronUp size={16} /> : <History size={16} />}
                        </button>
                        {isHistoryExpanded && (
                          <div className="mt-2 space-y-2">
                            {group.history.map(historyItem => (
                              <div key={historyItem.id} className="flex items-center justify-between gap-3 rounded-xl bg-white/70 dark:bg-slate-800/70 px-3 py-2">
                                <span className="text-[11px] font-bold text-gray-400">{dateLabel(historyItem.date, { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                                <span className="text-xs font-black text-gray-600 dark:text-gray-300">{money(historyItem.amount)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
              {incomeGroups.length === 0 && (
                <div className="bg-gray-50 dark:bg-slate-800 rounded-2xl p-4 border border-gray-100 dark:border-slate-700 text-center">
                  <p className="text-sm font-bold text-gray-400">{t.noIncome}</p>
                </div>
              )}
            </div>
          </div>
        </div>
        {pendingIncomeDelete && showDeleteConfirmModal && (
          <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 pointer-events-auto">
            <div className="absolute inset-0 bg-gray-900/60 backdrop-blur-md transition-all" onClick={() => setShowDeleteConfirmModal(false)}></div>
            <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full max-w-[360px] rounded-[40px] p-8 relative z-10 animate-scale-up shadow-2xl border border-white/50 dark:border-slate-800/50">
              <div className="text-center mb-8">
                <div className="w-20 h-20 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center mx-auto mb-4"><Trash2 size={40} className="text-red-500" /></div>
                <h3 className="text-2xl font-black text-gray-800 dark:text-white mb-3">{language === 'en' ? 'Delete Income?' : 'Geliri Sil?'}</h3>
                <p className="text-base text-gray-600 dark:text-gray-400 leading-relaxed">{language === 'en' ? 'Are you sure you want to delete this income?' : 'Bu geliri silmek istediğinize emin misiniz?'}</p>
              </div>
              <div className="flex gap-3">
                <button onClick={() => setShowDeleteConfirmModal(false)} className="flex-1 bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-gray-300 py-4 rounded-2xl font-bold transition-all hover:bg-gray-200 dark:hover:bg-slate-700">{t.cancel}</button>
                <button onClick={confirmDeleteTransaction} className="flex-1 bg-gradient-to-r from-red-600 to-red-500 text-white py-4 rounded-2xl font-bold shadow-lg hover:shadow-xl transition-all active:scale-95">{t.delete}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }

  const handleAddCard = () => {
    if (!newCardName) return
    const newCard = {
      id: 'acc' + (data.accounts.length + 1) + Math.random().toString(36).substr(2, 5),
      userId: newCardUser,
      name: newCardName,
      status: 1
    }
    setData(prev => ({ ...prev, accounts: [...prev.accounts, newCard] }))
    setNewCardName('')
  }

  const handleDeleteCard = (cardId) => {
    if (window.confirm('Bu kartı silmek istediğinize emin misiniz?')) {
      setData(prev => ({ ...prev, accounts: prev.accounts.map(a => a.id === cardId ? { ...a, status: 0 } : a) }))
    }
  }

  const handleAddUser = () => {
    if (!newUserName.trim()) return
    const newUserObj = {
      id: 'u' + (data.users.length + 1) + Math.random().toString(36).substr(2, 5),
      name: newUserName.trim(),
      symbol: newUserName.trim().charAt(0),
      status: 1
    }
    setData(prev => ({
      ...prev,
      users: [...prev.users, newUserObj]
    }))
    setNewUserName('')
    // Also set a default limit for the new user
    setUserLimits(prev => ({ ...prev, [newUserObj.id]: 10000 }))
  }

  const handleUpdateUserSymbol = (userId, symbol) => {
    setData(prev => ({
      ...prev,
      users: prev.users.map(u => u.id === userId ? { ...u, symbol } : u)
    }))
    setShowSymbolPicker(false)
    setSelectedUserForSymbol(null)
  }

  const handleDeleteUser = (userId) => {
    if (activeUsers.length <= 1) {
      alert('En az bir kullanıcı kalmalıdır.')
      return
    }
    if (window.confirm('Bu kişiyi silmek istediğinize emin misiniz?')) {
      setData(prev => ({ ...prev, users: prev.users.map(u => u.id === userId ? { ...u, status: 0 } : u) }))
      // Cleanup associated limits? optional
    }
  }

  const handleClaimAccount = async (userId) => {
    if (!profile?.id || !isSupabaseConfigured) return;
    try {
      const { error } = await supabase.from('users').update({ profile_id: profile.id }).eq('id', userId);
      if (error) throw error;
      
      setSuccessMessage("Hesabınız bu kişiyle başarıyla eşleştirildi.");
      setShowSuccessModal(true);
      
      fetchInitialData();
    } catch (err) {
      console.error("Claim error", err);
      alert("Hata: " + err.message);
    }
  };

  const handleUnclaimAccount = async (userId) => {
    if (!isSupabaseConfigured) return;
    try {
      const { error } = await supabase.from('users').update({ profile_id: null }).eq('id', userId);
      if (error) throw error;
      
      setSuccessMessage("Hesap eşleşmesi başarıyla kaldırıldı.");
      setShowSuccessModal(true);
      
      fetchInitialData();
    } catch (err) {
      console.error("Unclaim error", err);
      alert("Hata: " + err.message);
    }
  };



  const handleResetAllData = async () => {
    // Show password modal
    setPasswordInput('')
    setShowPasswordModal(true)
  }

  const handlePasswordSubmit = () => {
    if (passwordInput !== '5898') {
      alert('Yanlış şifre! İşlem iptal edildi.')
      setPasswordInput('')
      return
    }

    setShowPasswordModal(false)
    setShowResetConfirmModal(true)
  }

  const handleConfirmReset = async () => {
    setShowResetConfirmModal(false)

    if (isSupabaseConfigured) {
      try {
        // Clear Supabase tables
        await supabase.from('transactions').delete().neq('id', 'temp')
        await supabase.from('accounts').delete().neq('id', 'temp')
        await supabase.from('users').delete().neq('id', 'temp')
        await supabase.from('user_limits').delete().neq('user_id', 'temp')
        await supabase.from('recurring_payments').delete().neq('id', 'temp')
      } catch (error) {
        console.error('Error resetting Supabase:', error)
      }
    }

    setData({ users: [], accounts: [], transactions: [] })
    setUserLimits({})
    setSubscriptions([])
    alert('Bütün veriler başarıyla sıfırlandı.')
    window.location.reload()
  }

  const handleOpenPortfolio = async () => {
    console.log("handleOpenPortfolio called");
    try {
      // 1. Fetch last log for comparison (optional but helpful for 'lastTotal' sync)
      if (isSupabaseConfigured) {
        console.log("Fetching last portfolio log...");
        const { data: logs, error } = await supabase
          .from('portfolio_logs')
          .select('total_value, items')
          .eq('family_id', profile.family_id)
          .order('created_at', { ascending: false })
          .limit(1)

        if (error) {
          console.error("Supabase error fetching logs:", error);
        }

        if (logs && logs.length > 0) {
          console.log("Found log:", logs[0]);
          const logItems = typeof logs[0].items === 'string' ? JSON.parse(logs[0].items) : logs[0].items;
          setPortfolio(prev => ({
            ...prev,
            lastTotal: logs[0].total_value,
            lastItems: logItems,
            items: logItems // Auto-load last saved record
          }))
        } else {
          console.log("No logs found.");
          setPortfolio(prev => ({ ...prev, lastTotal: 0, lastItems: null }))
        }
      } else {
        console.log("Supabase not configured, skipping log fetch.");
      }
    } catch (e) {
      console.error("CRITICAL Error in handleOpenPortfolio:", e);
      alert("Portföy açılırken bir hata oluştu: " + e.message);
    } finally {
      console.log("Navigating to portfolio view...");
      setCurrentView('portfolio')
    }
  }

  const handleCheckReminders = async () => {
    try {
      console.log("Kontrol başlatılıyor...");

      let currentEvents = events || [];

      if (isSupabaseConfigured) {
        try {
          const { data, error } = await supabase.from('events').select('*');
          if (error) throw error;
          if (data) {
            currentEvents = data.map(e => ({ ...e }));
          }
        } catch (err) {
          console.error("Manual fetch error:", err);
          alert("Veri çekme hatası (Supabase): " + err.message);
        }
      }

      // Helper for YYYY-MM-DD
      const getYYYYMMDD = (d) => {
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
      };

      const today = new Date();
      const datesToCheck = [];

      // Collect next 30 days
      for (let i = 0; i < 30; i++) {
        const d = new Date(today);
        d.setDate(today.getDate() + i);
        datesToCheck.push(getYYYYMMDD(d));
      }

      if (!Array.isArray(currentEvents)) {
        throw new Error("Etkinlik listesi hatalı.");
      }

      const upcoming = currentEvents.filter(e => {
        // Robust matching: slice first 10 chars (YYYY-MM-DD)
        const cleanDate = e.date ? e.date.slice(0, 10) : '';
        return datesToCheck.includes(cleanDate);
      });

      if (upcoming.length > 0) {
        setUpcomingEvents(upcoming.sort((a, b) => a.date.localeCompare(b.date)));
        setShowReminderModal(true);
      } else {
        alert(`Önümüzdeki 30 gün için etkinlik bulunamadı.\n(Toplam Kayıt: ${currentEvents.length})`);
      }
    } catch (criticalError) {
      alert("KRİTİK HATA: " + criticalError.message);
      console.error(criticalError);
    }
  }


  const handleMigrateData = async () => {
    if (!profile?.family_id) return
    setIsRefreshing(true)
    try {
      const familyId = profile.family_id
      // Assign all orphan data to this family
      await supabase.from('users').update({ family_id: familyId }).is('family_id', null)
      await supabase.from('accounts').update({ family_id: familyId }).is('family_id', null)
      await supabase.from('transactions').update({ family_id: familyId }).is('family_id', null)
      await supabase.from('events').update({ family_id: familyId }).is('family_id', null)
      await supabase.from('user_limits').update({ family_id: familyId }).is('family_id', null)
      await supabase.from('needs_list').update({ family_id: familyId }).is('family_id', null)
      
      alert('Veriler başarıyla ailenize aktarıldı.')
      setShowMigrationModal(false)
      fetchInitialData()
    } catch (error) {
      console.error('Migration error:', error)
      alert('Veri aktarımı sırasında hata oluştu.')
    } finally {
      setIsRefreshing(false)
    }
  }

  const handleExportData = () => {
    const exportPayload = {
      exportedAt: new Date().toISOString(),
      app: 'AIEkonomi',
      language,
      currency,
      family: {
        id: profile?.family_id || null,
        name: profile?.families?.name || null,
        inviteCode: profile?.families?.invite_code || null
      },
      users: data.users || [],
      accounts: data.accounts || [],
      transactions: data.transactions || [],
      recurringPayments: subscriptions || [],
      portfolio,
      settings: {
        menuOrder,
        isBalanceHidden
      }
    };

    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `aiekonomi-export-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  // Auth & Loading Gates
  if (authLoading) {
    return (
      <div className="min-h-[100dvh] overflow-hidden flex items-center justify-center bg-[#F2F4F8] dark:bg-[#111827] px-6 text-slate-900 dark:text-white">
        <div className="relative flex flex-col items-center justify-center text-center animate-fade-in">
          <div className="absolute -top-24 left-1/2 h-44 w-44 -translate-x-1/2 rounded-full bg-emerald-300/25 blur-3xl dark:bg-emerald-400/15"></div>
          <div className="absolute top-12 -left-20 h-32 w-32 rounded-full bg-amber-300/25 blur-3xl dark:bg-amber-300/10"></div>
          <div className="absolute top-20 -right-20 h-36 w-36 rounded-full bg-sky-300/25 blur-3xl dark:bg-sky-300/10"></div>

          <div className="splash-orbit mb-7">
            <div className="splash-orbit-dot"></div>
            <div className="relative z-10 flex h-24 w-24 items-center justify-center rounded-[28px] bg-white shadow-2xl shadow-slate-300/50 ring-1 ring-slate-200 dark:bg-slate-900 dark:shadow-black/30 dark:ring-slate-700">
              <Wallet className="h-11 w-11 text-emerald-600 dark:text-emerald-400" strokeWidth={2.2} />
              <Coins className="absolute -right-3 -bottom-3 h-10 w-10 rounded-2xl bg-amber-100 p-2 text-amber-600 shadow-lg dark:bg-amber-900/50 dark:text-amber-300" strokeWidth={2.3} />
            </div>
          </div>

          <h1 className="text-3xl font-black tracking-normal">AIEkonomi</h1>
          <p className="mt-2 text-sm font-bold text-slate-500 dark:text-slate-400">Veriler hazırlanıyor...</p>
          <span className="mt-3 rounded-full border border-slate-200 bg-white/70 px-3 py-1 text-[11px] font-black text-slate-400 shadow-sm dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-500">
            v{appVersion}
          </span>

          <div className="mt-7 flex items-end gap-2" aria-hidden="true">
            <span className="splash-bar h-5 bg-emerald-500"></span>
            <span className="splash-bar h-8 bg-sky-500"></span>
            <span className="splash-bar h-6 bg-amber-500"></span>
            <span className="splash-bar h-10 bg-indigo-500"></span>
          </div>
        </div>
      </div>
    )
  }

  if (!session) {
    return <LoginScreen />
  }

  if (!profile?.family_id) {
    return <FamilySetup />
  }

  const assistant = <FinanceAssistant key={profile.id + profile.family_id}
    family={profile.family_id} accounts={activeAccounts.filter(a => isAuthorized(a.userId))}
    users={activeUsers.filter(u => isAuthorized(u.id))} categoryOf={getStoredTransactionCategory}
    categories={expenseCategories} clean={getDisplayDescription} refresh={fetchInitialData}
    local={isLocalRuntime || !session?.access_token} />

  const paymentCalendarCopy = paymentCalendarTranslations[language === 'en' ? 'en' : 'tr']

  const submitCalendarPayment = async (event) => {
    event.preventDefault()
    if (calendarPaymentSave.current) return
    const account = activeAccounts.find(item => item.id === subscriptionAccount)
    if (!account || !isAuthorized(account.userId)) {
      alert(paymentCalendarCopy.accountPermission)
      return
    }
    calendarPaymentSave.current = true
    setSavingCalendarPayment(true)
    try {
      await handleAddSubscription(event)
    } catch {
      alert(paymentCalendarCopy.saveError)
    } finally {
      calendarPaymentSave.current = false
      setSavingCalendarPayment(false)
    }
  }

  const canManageCalendarPlan = (plan) => {
    const owner = data.accounts.find(account => account.id === plan.accountId)?.userId || plan.userId
    return isAuthorized(owner) && (!plan.userId || isAuthorized(plan.userId))
  }

  const editCalendarPlan = (plan) => {
    const account = data.accounts.find(item => item.id === plan.accountId)
    handleEditSubscription({ ...plan, userId: plan.userId || account?.userId })
  }

  const deactivateCalendarPlan = async (id) => {
    const plan = subscriptions.find(item => item.id === id && item.status !== 0)
    if (!plan || !canManageCalendarPlan(plan) || calendarPaymentSave.current) return false
    calendarPaymentSave.current = true
    setSavingCalendarPayment(true)
    try {
      if (!(await deleteRecurringPaymentFromSupabase(id, true))) return false
      setSubscriptions(previous => previous.map(item => item.id === id ? { ...item, status: 0 } : item))
      if (editingSubscription?.id === id) resetSubscriptionForm()
      return true
    } catch {
      return false
    } finally {
      calendarPaymentSave.current = false
      setSavingCalendarPayment(false)
    }
  }

  const renderSubscriptionModal = (calendar = false, showPlans = !calendar) => (
        <div className={`${calendar ? 'fixed' : 'absolute'} inset-0 z-[70] flex items-end sm:items-center justify-center pointer-events-none`}>
          <div className="fixed inset-0 bg-gray-900/40 backdrop-blur-md pointer-events-auto transition-opacity" onClick={closeSubscriptionModal}></div>
          <div role={calendar ? 'dialog' : undefined} aria-modal={calendar || undefined}
            aria-labelledby={calendar ? 'payment-plan-dialog-title' : undefined}
            onKeyDown={calendar ? event => { if (event.key === 'Escape') closeSubscriptionModal() } : undefined}
            className={`bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full sm:w-[420px] max-h-[90vh] rounded-t-[40px] sm:rounded-[40px] ${calendar ? 'p-4 overscroll-contain' : 'p-6'} sm:p-8 relative z-10 animate-slide-up shadow-2xl flex flex-col pointer-events-auto border border-white/50 dark:border-slate-800/50 transition-colors`}>
            <div className="w-16 h-1.5 bg-gray-300/50 rounded-full mx-auto mb-8 sm:hidden"></div>
            <div className="flex justify-between items-center mb-6">
              <div>
                <h3 id={calendar ? 'payment-plan-dialog-title' : undefined} className="text-2xl font-black text-gray-800 dark:text-white tracking-tight transition-colors">{calendar ? (showPlans ? paymentCalendarCopy.managePlans : (editingSubscription ? paymentCalendarCopy.editPlan : t.addPayment)) : (editingSubscription ? 'Ödemeyi Düzenle' : t.recurringPayments)}</h3>
                <p className="text-sm text-gray-500 font-medium">{language === 'en' ? 'Automatically write subscriptions, loans, and fixed expenses' : 'Abonelik, kredi ve sabit giderleri otomatik yaz'}</p>
              </div>
              <button onClick={closeSubscriptionModal} autoFocus={calendar} aria-label={paymentCalendarCopy.close} className="w-10 h-10 shrink-0 rounded-full bg-gray-50 dark:bg-slate-800 flex items-center justify-center text-gray-400 font-bold text-xl hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors">x</button>
            </div>

            <div className="flex min-h-0 flex-col overflow-y-auto custom-scrollbar pr-1 overscroll-contain">
              <form ref={calendar ? subscriptionFormRef : undefined} onSubmit={calendar ? submitCalendarPayment : handleAddSubscription} className="shrink-0 space-y-4 mb-6">
                <div className={`bg-gray-100/50 dark:bg-slate-800 p-1.5 rounded-2xl grid ${calendar && showPlans ? 'grid-cols-3' : 'grid-cols-2'} gap-1 border border-gray-100 dark:border-slate-700 transition-colors`}>
                  {Object.entries(calendar ? { subscription: recurringPaymentTypes.subscription, fixed: { shortLabel: paymentCalendarCopy.fixed }, ...(showPlans ? { debt: recurringPaymentTypes.debt } : {}) } : recurringPaymentTypes).map(([key, item]) => (
                    <button key={key} type="button" onClick={() => setSubscriptionPaymentType(key)} className={`py-3 px-2 rounded-xl text-[11px] font-bold transition-all duration-300 ${subscriptionPaymentType === key ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-sm scale-[1.02]' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'}`}>
                      {item.shortLabel}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2">
                    <label className="block text-xs font-bold text-gray-400 mb-2 uppercase tracking-wide pl-2">{t.paymentName}</label>
                    <input type="text" className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" placeholder={subscriptionPaymentType === 'debt' ? (language === 'en' ? 'Mortgage, car loan...' : 'Ev kredisi, araç kredisi...') : (language === 'en' ? 'Netflix, rent, dues...' : 'Netflix, kira, aidat...')} value={subscriptionName} onChange={e => setSubscriptionName(e.target.value)} />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs font-bold text-gray-400 mb-2 uppercase tracking-wide pl-2">{t.monthlyAmount}</label>
                    <input type="number" inputMode="decimal" step="0.01" className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" placeholder="0" value={subscriptionAmount} onChange={e => setSubscriptionAmount(e.target.value)} />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs font-bold text-gray-400 mb-2 uppercase tracking-wide pl-2">{t.paymentDay}</label>
                    <input type="number" min="1" max="28" inputMode="numeric" className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" placeholder="15" value={subscriptionDueDay} onChange={e => setSubscriptionDueDay(e.target.value)} />
                  </div>
                  {subscriptionPaymentType === 'debt' && (
                    <>
                      <div>
                        <label className="block text-xs font-bold text-gray-400 mb-2 uppercase tracking-wide pl-2">{t.totalInstallments}</label>
                        <input type="number" min="1" inputMode="numeric" className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" placeholder="120" value={subscriptionTotalInstallments} onChange={e => setSubscriptionTotalInstallments(e.target.value)} />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-gray-400 mb-2 uppercase tracking-wide pl-2">{t.paid}</label>
                        <input type="number" min="0" inputMode="numeric" className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" placeholder="0" value={subscriptionPaidInstallments} onChange={e => setSubscriptionPaidInstallments(e.target.value)} />
                      </div>
                    </>
                  )}
                </div>

                <div className="bg-gray-100/50 dark:bg-slate-800 p-1.5 rounded-2xl flex flex-wrap gap-1 border border-gray-100 dark:border-slate-700 transition-colors">
                  {authorizedUsers.map(u => (
                    <button key={u.id} type="button" onClick={() => handleSubscriptionUserChange(u.id)} className={`flex-1 py-3 rounded-xl text-sm font-bold transition-all duration-300 ${subscriptionUser === u.id ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-sm scale-[1.02]' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'}`}>{u.name}</button>
                  ))}
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-400 mb-2 uppercase tracking-wide pl-2">{t.account}</label>
                  <select className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 appearance-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all cursor-pointer" value={subscriptionAccount} onChange={e => setSubscriptionAccount(e.target.value)}>
                    {activeAccounts.length === 0 && <option value="">{t.selectCardFirst}</option>}
                    {calendar && subscriptionAccount && !activeAccounts.some(account => account.id === subscriptionAccount) && (
                      <option value={subscriptionAccount} disabled>{paymentCalendarCopy.activeAccount}</option>
                    )}
                    {(activeAccounts.filter(a => a.userId === subscriptionUser).length > 0 ? activeAccounts.filter(a => a.userId === subscriptionUser) : activeAccounts).filter(account => !calendar || isAuthorized(account.userId)).map(acc => (
                      <option key={acc.id} value={acc.id}>{acc.name}</option>
                    ))}
                  </select>
                </div>

                <button type="submit" disabled={calendar && savingCalendarPayment} className="w-full bg-gray-900 dark:bg-white text-white dark:text-gray-900 py-4 rounded-2xl font-bold shadow-xl shadow-gray-200 dark:shadow-slate-800 active:scale-[0.98] transition-all hover:bg-black dark:hover:bg-gray-200 flex items-center justify-center gap-2 disabled:opacity-50">
                  {editingSubscription ? <Edit2 size={18} /> : <Plus size={18} />}
                  <span>{editingSubscription ? (calendar ? paymentCalendarCopy.save : 'Değişikliği Kaydet') : t.addPayment}</span>
                </button>
              </form>

              {showPlans && <div className={calendar ? 'order-first mb-5 space-y-3' : 'space-y-3'}>
                {subscriptions.filter(item => item.status !== 0).map(item => {
                  const account = activeAccounts.find(acc => acc.id === item.accountId)
                  const paymentType = getRecurringPaymentType(item)
                  const installmentInfo = getRecurringInstallmentInfo(item)
                  const disabled = calendar && (savingCalendarPayment || !canManageCalendarPlan(item))
                  return (
                    <div key={item.id} className="bg-gray-50 dark:bg-slate-800 rounded-2xl p-4 border border-gray-100 dark:border-slate-700 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-black text-gray-800 dark:text-white truncate">{item.name}</p>
                        <p className="text-[11px] font-bold text-gray-400">{paymentType.label} - {account?.name || t.noAccount} - {t.everyMonth} {item.dueDay || 15}</p>
                        {installmentInfo && (
                          <p className="text-[11px] font-bold text-gray-500 dark:text-gray-300 mt-1">
                            {installmentInfo.nextInstallment}/{installmentInfo.total} taksit - Kalan {installmentInfo.remainingAfterThisMonth} - {money(installmentInfo.remainingDebt, { maximumFractionDigits: 0 })}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-sm font-black text-indigo-600 dark:text-indigo-400">{money(item.amount)}</span>
                        <button type="button" disabled={disabled} onClick={() => {
                          if (!calendar) {
                            handleEditSubscription(item)
                            return
                          }
                          editCalendarPlan(item)
                          subscriptionFormRef.current?.scrollIntoView({ block: 'start' })
                        }} aria-label={calendar ? paymentCalendarCopy.editPlan : undefined} className="w-9 h-9 rounded-xl bg-indigo-50 disabled:opacity-40 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-300 flex items-center justify-center hover:bg-indigo-100 dark:hover:bg-indigo-900/30 transition-colors" title="Kartı veya ödeme bilgilerini düzenle">
                          <Edit2 size={16} />
                        </button>
                        <button type="button" disabled={disabled} onClick={async () => {
                          if (!calendar) {
                            await handleDeleteSubscription(item.id)
                            return
                          }
                          if (window.confirm(paymentCalendarCopy.confirmDeactivate) && !(await deactivateCalendarPlan(item.id))) {
                            alert(paymentCalendarCopy.deactivateError)
                          }
                        }} aria-label={calendar ? paymentCalendarCopy.deactivate : undefined} className="w-9 h-9 rounded-xl bg-red-50 disabled:opacity-40 dark:bg-red-900/20 text-red-500 flex items-center justify-center hover:bg-red-100 dark:hover:bg-red-900/30 transition-colors">
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  )
                })}
                {subscriptions.filter(item => item.status !== 0).length === 0 && null}
              </div>}
            </div>
          </div>
        </div>
  )

  if (currentView === 'paymentCalendar') {
    const today = getIstanbulToday()
    const todayKey = formatDateKey(today)
    const mergePayments = (projections) => buildCalendarPayments(data.transactions || [], projections, getDisplayDescription)
    const getMonthPayments = (month) => {
      const first = parseDateKey(`${month}-01`)
      const last = new Date(first.getFullYear(), first.getMonth() + 1, 0)
      const projections = month < todayKey.slice(0, 7) ? [] : getRecurringOccurrencesForRange(first, last)
      return mergePayments(projections).filter(payment => payment.date.slice(0, 7) === month)
    }
    const upcoming = mergePayments(getRecurringOccurrencesForRange(today, addDays(today, 30)))
      .filter(payment => !payment.recorded)

    return (
      <>
        <div inert={showSubscriptionModal}>
          <PaymentCalendar
            today={todayKey}
            getMonthPayments={getMonthPayments}
            upcoming={upcoming}
            plans={subscriptions}
            accounts={data.accounts}
            language={language}
            money={money}
            canManage={canManageCalendarPlan}
            onManage={() => {
              resetSubscriptionForm()
              setShowCalendarPlanList(true)
              if (authorizedUsers.length) handleSubscriptionUserChange(authorizedUsers[0].id)
              setShowSubscriptionModal(true)
            }}
            onBack={() => setCurrentView('economy')}
            onAdd={(day) => {
              setShowCalendarPlanList(false)
              resetSubscriptionForm()
              if (authorizedUsers.length) handleSubscriptionUserChange(authorizedUsers[0].id)
              if (day) setSubscriptionDueDay(String(day))
              setShowSubscriptionModal(true)
            }}
            onEdit={(plan) => {
              setShowCalendarPlanList(false)
              editCalendarPlan(plan)
              setShowSubscriptionModal(true)
            }}
            onDeactivate={deactivateCalendarPlan}
          />
        </div>
        {showSubscriptionModal && renderSubscriptionModal(true, showCalendarPlanList)}
      </>
    )
  }

  // Render Welcome Screen
  if (currentView === 'welcome') {
    return (
      <>
        {/* Migration Modal */}
        {showMigrationModal && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-6">
            <div className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm" />
            <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] p-8 max-w-sm w-full relative z-10 animate-scale-up shadow-2xl border border-slate-200 dark:border-slate-800">
              <div className="w-16 h-16 bg-amber-100 dark:bg-amber-900/30 rounded-2xl flex items-center justify-center mb-6">
                <Share2 className="w-8 h-8 text-amber-600 dark:text-amber-400" />
              </div>
              <h2 className="text-2xl font-bold text-slate-900 dark:text-white mb-2">Verileri Aktar?</h2>
              <p className="text-slate-500 dark:text-slate-400 mb-8 text-sm leading-relaxed">
                Sistemde sahipsiz veriler bulundu. Bu verileri yeni aile grubunuza aktarmak ister misiniz?
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowMigrationModal(false)}
                  className="flex-1 py-4 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-bold rounded-2xl transition-all"
                >
                  Hayır
                </button>
                <button
                  onClick={handleMigrateData}
                  className="flex-1 py-4 bg-indigo-600 text-white font-bold rounded-2xl shadow-lg shadow-indigo-600/20 active:scale-95 transition-all"
                >
                  Evet, Aktar
                </button>
              </div>
            </div>
          </div>
        )}

        {assistant}
        <WelcomeScreen
          onNavigate={setCurrentView}
          darkMode={darkMode}
          toggleTheme={toggleTheme}
          onCheckReminders={handleCheckReminders}
          onShowFeedback={() => setShowFeedbackModal(true)}
          profile={profile}
          isFamilyAdmin={isFamilyAdmin}
          onSignOut={signOut}
          onSwitchFamily={handleSwitchFamily}
          onOpenFamily={() => setShowFamilyModal(true)}
          language={language}
          setLanguage={setLanguage}
          showLanguagePrompt={showLanguagePrompt}
        />
        {showReminderModal && (
          <ReminderModal
            events={upcomingEvents}
            onClose={() => setShowReminderModal(false)}
            language={language}
          />
        )}
        <FeedbackModal
          isOpen={showFeedbackModal}
          onClose={() => setShowFeedbackModal(false)}
          language={language}
        />

        <SettingsModal
          isOpen={showSettingsModal}
          onClose={() => setShowSettingsModal(false)}
          onOpenUsers={() => { setShowUserModal(true); setIsMenuOpen(false); }}
          onOpenCards={() => setShowCardsModal(true)}
          onOpenLimit={() => { setShowLimitModal(true); setIsMenuOpen(false); }}
          onOpenIncome={() => { setEditingTransaction(null); setIncomeDate(formatDateKey(getIstanbulToday())); setShowIncomeModal(true); }}
          onResetAll={handleResetAllData}
          language={language}
          setLanguage={setLanguage}
          currency={currency}
          setCurrency={setCurrency}
          onExportData={handleExportData}
        />
        {renderIncomeModal()}

        <FamilyModal
          isOpen={showFamilyModal}
          onClose={() => setShowFamilyModal(false)}
          profile={profile}
          onSwitchFamily={handleSwitchFamily}
          onSignOut={signOut}
          language={language}
        />

        {showSwitchFamilyModal && (
          <div className="absolute inset-0 z-[130] flex items-center justify-center p-4">
            <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-md transition-all" onClick={() => setShowSwitchFamilyModal(false)}></div>
            <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full max-w-[360px] rounded-[40px] p-8 relative z-10 animate-scale-up shadow-2xl border border-white/50 dark:border-slate-800/50">
              <div className="text-center mb-8">
                <div className="w-20 h-20 bg-indigo-100 dark:bg-indigo-900/30 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Users size={40} className="text-indigo-500" />
                </div>
                <h3 className="text-2xl font-black text-gray-800 dark:text-white mb-3">Aileyi Değiştir?</h3>
                <p className="text-base text-gray-600 dark:text-gray-400 leading-relaxed">
                  Mevcut aile grubundan ayrılıp başka bir gruba geçmek istediğinize emin misiniz?
                </p>
                <p className="text-xs text-gray-400 mt-4 px-4">
                  Mevcut grubunuzun bilgilerini tekrar girmek için davet koduna ihtiyacınız olacak.
                </p>
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => setShowSwitchFamilyModal(false)}
                  className="flex-1 bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-gray-300 py-4 rounded-2xl font-bold transition-all hover:bg-gray-200 dark:hover:bg-slate-700"
                >
                  Vazgeç
                </button>
                <button
                  onClick={confirmSwitchFamily}
                  className="flex-1 bg-gradient-to-r from-indigo-600 to-violet-600 text-white py-4 rounded-2xl font-bold shadow-lg hover:shadow-xl transition-all active:scale-95"
                >
                  Değiştir
                </button>
              </div>
            </div>
          </div>
        )}

        {showSuccessModal && (
          <div className="absolute inset-0 z-[150] flex items-center justify-center p-4">
            <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-md transition-all" onClick={() => setShowSuccessModal(false)}></div>
            <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full max-w-[360px] rounded-[40px] p-8 relative z-10 animate-scale-up shadow-2xl border border-white/50 dark:border-slate-800/50">
              <div className="text-center mb-6">
                <div className="w-20 h-20 bg-green-100 dark:bg-green-900/30 rounded-full flex items-center justify-center mx-auto mb-4 animate-bounce">
                  <CheckCircle size={48} className="text-green-500" strokeWidth={2.5} />
                </div>
                <h3 className="text-2xl font-black text-gray-800 dark:text-white mb-3">{t.success}</h3>
                <p className="text-base text-gray-600 dark:text-gray-400 leading-relaxed">
                  {successMessage}
                </p>
              </div>
              <button
                onClick={() => setShowSuccessModal(false)}
                className="w-full bg-gradient-to-r from-green-600 to-green-500 text-white py-4 rounded-2xl font-bold shadow-lg hover:shadow-xl transition-all active:scale-95"
              >
                {t.ok}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  // Render Needs List
  if (currentView === 'needs') {
    return (
      <>
        <NeedsList
          onBack={() => setCurrentView('welcome')}
          isSupabaseConfigured={isSupabaseConfigured}
          language={language}
        />
        {showReminderModal && (
          <ReminderModal
            events={upcomingEvents}
            onClose={() => setShowReminderModal(false)}
            language={language}
          />
        )}
      </>
    )
  }

  // Render Events Calendar
  if (currentView === 'events') {
    return (
      <>
        <EventsCalendar
          onBack={() => setCurrentView('welcome')}
          events={events}
          onAddEvent={handleAddEvent}
          onDeleteEvent={handleDeleteEvent}
          onUpdateEvent={handleUpdateEvent}
          language={language}
        />
        {showReminderModal && (
          <ReminderModal
            events={upcomingEvents}
            onClose={() => setShowReminderModal(false)}
            language={language}
          />
        )}
      </>
    )
  }

  // Render Portfolio View
  if (currentView === 'portfolio') {
    return (
      <>
        <PortfolioView
          onBack={() => setCurrentView('economy')}
          portfolio={portfolio}
          setPortfolio={setPortfolio}
          goldPrices={goldPrices}
          goldFetchError={goldFetchError}
          fetchGoldPrices={fetchGoldPrices}
          lastUpdateTime={lastUpdateTime}
          isSupabaseConfigured={isSupabaseConfigured}
          profile={profile}
          money={money}
          currencySymbol={currencySymbol}
          language={language}
        />
        {showReminderModal && (
          <ReminderModal
            events={upcomingEvents}
            onClose={() => setShowReminderModal(false)}
            language={language}
          />
        )}
      </>
    )
  }

  if (currentView === 'cashflow') {
    const formatCurrencyCompact = (value) => money(value, { maximumFractionDigits: 0 })

    const formatCashFlowDate = (dateKey) => {
      const date = parseDateKey(dateKey)
      const today = getIstanbulToday()
      const tomorrow = addDays(today, 1)
      if (dateKey === formatDateKey(today)) return t.today
      if (dateKey === formatDateKey(tomorrow)) return t.tomorrow
      return dateLabel(date, { day: 'numeric', month: 'long' })
    }

    const cashFlowPeriodDays = Math.max(
      Math.round((cashFlowSelectedRange.endDate - cashFlowSelectedRange.startDate) / (1000 * 60 * 60 * 24)),
      0
    )
    const cashFlowStatus = cashFlowSelectedRange.net >= 0
      ? { label: t.comfortable, className: 'bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-300' }
      : { label: t.deficit, className: 'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-300' }
    const cashFlowGroupedItems = cashFlowSelectedRange.items.reduce((groups, item) => {
      if (!groups[item.date]) groups[item.date] = []
      groups[item.date].push(item)
      return groups
    }, {})
    const renderCashFlowDatePicker = (label, value, onChange) => (
      <label className="min-w-0">
        <span className="block text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-gray-400 mb-1.5 px-1">{label}</span>
        <div className="relative">
          <input
            type="date"
            value={value}
            onChange={e => onChange(e.target.value)}
            className="absolute inset-0 h-full w-full opacity-0 cursor-pointer"
          />
          <div className="min-h-[46px] w-full px-2.5 py-3 bg-gray-50/70 dark:bg-slate-800 text-gray-800 dark:text-white rounded-2xl border border-gray-200 dark:border-slate-700 flex items-center justify-between gap-1.5 pointer-events-none">
            <span className="min-w-0 text-[14px] min-[390px]:text-[15px] sm:text-base font-black leading-none tracking-normal truncate">
              {formatCashFlowDate(value)}
            </span>
            <Calendar size={15} className="shrink-0 text-gray-400" strokeWidth={2.5} />
          </div>
        </div>
      </label>
    )

    return (
      <div className="fixed inset-0 bg-[#F2F4F8] dark:bg-slate-950 z-[100] flex flex-col animate-in slide-in-from-right duration-300">
        <header className="px-6 md:px-8 pt-[calc(1rem+var(--safe-area-inset-top))] pb-4 flex items-center gap-4 bg-[#F2F4F8] dark:bg-slate-950 border-b border-gray-100 dark:border-slate-800 sticky top-0 z-20 transition-colors">
          <button
            onClick={() => setCurrentView('economy')}
            className="w-10 h-10 bg-white dark:bg-slate-800 shadow-sm rounded-xl flex items-center justify-center border border-gray-100 dark:border-slate-700 text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-all active:scale-95"
          >
            <ArrowLeft size={20} strokeWidth={2.5} />
          </button>
          <div>
            <h3 className="text-xl font-black text-gray-800 dark:text-white tracking-tight">{t.cashFlow}</h3>
            <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">{language === 'en' ? 'Short, medium and long term view' : 'Kısa, orta ve uzun vadeli görünüm'}</p>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto custom-scrollbar p-5 sm:p-6 space-y-5">
          <section className="bg-white dark:bg-slate-900 rounded-[28px] p-5 border border-gray-100 dark:border-slate-800 shadow-sm space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setCashFlowUser('all')} className={`px-4 py-2 rounded-2xl text-xs font-black transition-all ${cashFlowUser === 'all' ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm' : 'bg-gray-100 dark:bg-slate-800 text-gray-500 dark:text-gray-300'}`}>
                {t.all}
              </button>
              {activeUsers.map(user => (
                <button key={user.id} type="button" onClick={() => setCashFlowUser(user.id)} className={`px-4 py-2 rounded-2xl text-xs font-black transition-all ${cashFlowUser === user.id ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm' : 'bg-gray-100 dark:bg-slate-800 text-gray-500 dark:text-gray-300'}`}>
                  {user.name}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-5 gap-2">
              {[7, 30, 90].map(days => (
                <button
                  key={`cashflow-days-${days}`}
                  type="button"
                  onClick={() => {
                    const start = getIstanbulToday()
                    setCashFlowStartDate(formatDateKey(start))
                    setCashFlowEndDate(formatDateKey(addDays(start, days)))
                    setCashFlowMode('days')
                    setShowCashFlowCustomDates(false)
                  }}
                  className={`py-3 rounded-2xl text-xs font-black transition-all ${cashFlowMode === 'days' && cashFlowPeriodDays === days ? 'bg-green-600 text-white shadow-lg shadow-green-200 dark:shadow-none' : 'bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-300'}`}
                >
                  {days} {t.days}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setCashFlowMonth((cashFlowStartDate || formatDateKey(getIstanbulToday())).slice(0, 7))}
                className={`py-3 rounded-2xl text-xs font-black transition-all ${cashFlowMode === 'month' ? 'bg-green-600 text-white shadow-lg shadow-green-200 dark:shadow-none' : 'bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-300'}`}
              >
                {t.month}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowCashFlowCustomDates(prev => !prev)
                  setCashFlowMode('custom')
                }}
                className={`py-3 rounded-2xl text-xs font-black transition-all ${cashFlowMode === 'custom' && showCashFlowCustomDates ? 'bg-green-600 text-white shadow-lg shadow-green-200 dark:shadow-none' : 'bg-gray-100 dark:bg-slate-800 text-gray-500 dark:text-gray-300'}`}
              >
                {t.custom}
              </button>
            </div>

            {cashFlowMode === 'month' && (
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-green-50 dark:bg-green-900/20 p-2 border border-green-100 dark:border-green-900/30">
                <button
                  type="button"
                  aria-label={language === 'en' ? 'Previous month' : 'Önceki ay'}
                  onClick={() => {
                    const date = parseDateKey(cashFlowStartDate || formatDateKey(getIstanbulToday()))
                    date.setMonth(date.getMonth() - 1)
                    setCashFlowMonth(formatDateKey(date).slice(0, 7))
                  }}
                  className="w-10 h-10 rounded-xl bg-white dark:bg-slate-800 text-green-700 dark:text-green-300 flex items-center justify-center shadow-sm active:scale-95 transition-transform"
                >
                  <ArrowLeft size={18} strokeWidth={3} />
                </button>
                <button
                  type="button"
                  onClick={() => setCashFlowMonth(formatDateKey(getIstanbulToday()).slice(0, 7))}
                  className="text-sm font-black text-green-800 dark:text-green-200 capitalize"
                >
                  {dateLabel(cashFlowSelectedRange.startDate, { month: 'long', year: 'numeric' })}
                </button>
                <button
                  type="button"
                  aria-label={language === 'en' ? 'Next month' : 'Sonraki ay'}
                  onClick={() => {
                    const date = parseDateKey(cashFlowStartDate || formatDateKey(getIstanbulToday()))
                    date.setMonth(date.getMonth() + 1)
                    setCashFlowMonth(formatDateKey(date).slice(0, 7))
                  }}
                  className="w-10 h-10 rounded-xl bg-white dark:bg-slate-800 text-green-700 dark:text-green-300 flex items-center justify-center shadow-sm active:scale-95 transition-transform"
                >
                  <ArrowRight size={18} strokeWidth={3} />
                </button>
              </div>
            )}

            {showCashFlowCustomDates && (
              <div className="grid grid-cols-2 gap-2 sm:gap-3 overflow-hidden">
                {renderCashFlowDatePicker(t.start, cashFlowStartDate, value => {
                  setCashFlowStartDate(value)
                  setCashFlowMode('custom')
                })}
                {renderCashFlowDatePicker(t.end, cashFlowEndDate, value => {
                  setCashFlowEndDate(value)
                  setCashFlowMode('custom')
                })}
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-slate-900 rounded-[32px] p-6 border border-gray-100 dark:border-slate-800 shadow-sm">
            <div className="flex items-start justify-between gap-4 mb-6">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">{t.selectedPeriod}</p>
                <h4 className="text-lg font-black text-slate-800 dark:text-white mt-1">
                  {formatCashFlowDate(formatDateKey(cashFlowSelectedRange.startDate))} - {formatCashFlowDate(formatDateKey(cashFlowSelectedRange.endDate))}
                </h4>
              </div>
              <span className={`px-3 py-1.5 rounded-2xl text-[10px] font-black ${cashFlowStatus.className}`}>
                {cashFlowStatus.label}
              </span>
            </div>

            <p className={`text-4xl font-black tracking-tight mb-6 ${cashFlowSelectedRange.net >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500 dark:text-red-400'}`}>
              {formatCurrencyCompact(cashFlowSelectedRange.net)}
            </p>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-3xl bg-green-50 dark:bg-green-900/20 p-4 border border-green-100 dark:border-green-900/30">
                <p className="text-[10px] font-black uppercase tracking-widest text-green-500 dark:text-green-400 mb-1">{t.income}</p>
                <p className="font-black text-green-700 dark:text-green-300">{formatCurrencyCompact(cashFlowSelectedRange.income)}</p>
              </div>
              <div className="rounded-3xl bg-red-50 dark:bg-red-900/20 p-4 border border-red-100 dark:border-red-900/30">
                <p className="text-[10px] font-black uppercase tracking-widest text-red-400 dark:text-red-300 mb-1">{t.expense}</p>
                <p className="font-black text-red-600 dark:text-red-300">{formatCurrencyCompact(cashFlowSelectedRange.expenses)}</p>
              </div>
            </div>
          </section>

          <section className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <h4 className="text-sm font-black text-slate-700 dark:text-slate-200">{t.movements}</h4>
              <span className="text-[10px] font-bold text-gray-400">{cashFlowSelectedRange.items.length} {t.record}</span>
            </div>

            {Object.entries(cashFlowGroupedItems).map(([dateKey, items]) => (
              <div key={dateKey} className="space-y-2">
                <div className="px-1 py-1">
                  <p className="text-[11px] font-black uppercase tracking-widest text-gray-400">{formatCashFlowDate(dateKey)}</p>
                </div>
                {items.map(item => {
                  const account = reportAccounts.find(acc => acc.id === item.accountId)
                  const isIncome = isIncomeTransaction(item)
                  const isCredit = isIncome || isRefund(item)
                  const categoryMeta = getCategoryMeta(item.category || inferTransactionCategory(item.description, item.type), item.type)
                  return (
                    <div key={item.id} className="bg-white dark:bg-slate-900 rounded-3xl p-4 border border-gray-100 dark:border-slate-800 flex items-center justify-between gap-4 shadow-sm">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <p className="font-black text-slate-800 dark:text-white truncate">{item.description}</p>
                          {item.source === 'recurring' && (
                            <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300 text-[9px] font-black uppercase tracking-wide">{t.planned}</span>
                          )}
                          {isIncome && (
                            <span className="px-2 py-0.5 rounded-full bg-green-50 dark:bg-green-900/30 text-green-600 dark:text-green-300 text-[9px] font-black uppercase tracking-wide">{t.income}</span>
                          )}
                          {!isCredit && (
                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wide border ${categoryMeta.className}`}>{categoryMeta.label}</span>
                          )}
                        </div>
                        <p className="text-[11px] font-bold text-gray-400">{account?.name || t.noAccount}</p>
                      </div>
                      <p className={`font-black text-sm shrink-0 ${isCredit ? 'text-green-600 dark:text-green-400' : 'text-red-500 dark:text-red-400'}`}>
                        {isCredit ? '+' : '-'}{formatCurrencyCompact(Math.abs(item.amount))}
                      </p>
                    </div>
                  )
                })}
              </div>
            ))}

            {cashFlowSelectedRange.items.length === 0 && (
              <div className="bg-white/70 dark:bg-slate-900/70 rounded-3xl p-6 border border-gray-100 dark:border-slate-800 text-center">
                <p className="text-sm font-bold text-gray-400">{t.noCashFlow}</p>
              </div>
            )}
          </section>
        </main>
      </div>
    )
  }

  // Render Budget Detail View
  if (currentView === 'budgetDetail') {
    const totalLimit = Object.values(userLimits).reduce((sum, limit) => sum + limit, 0);

    return (
      <div
        className="fixed inset-0 bg-[#f0f2fb] dark:bg-slate-950 z-[100] flex flex-col animate-in slide-in-from-right duration-300"
        onTouchStart={refundPurchase ? undefined : handleTouchStart}
        onTouchMove={refundPurchase ? undefined : handleTouchMove}
        onTouchEnd={refundPurchase ? undefined : handleTouchEnd}
      >
        <header className="px-4 md:px-8 pt-[calc(1rem+var(--safe-area-inset-top))] pb-4 flex items-center justify-between bg-[#f0f2fb] dark:bg-slate-950 border-b border-gray-100 dark:border-slate-800 backdrop-blur-md sticky top-0 z-20 transition-colors">
          <div className="flex items-center gap-4">
            <button
              onClick={closeBudgetDetail}
              aria-label={t.back}
              className="w-10 h-10 bg-white dark:bg-slate-800 shadow-sm rounded-xl flex items-center justify-center border border-gray-100 dark:border-slate-700 text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-all active:scale-95"
            >
              <ArrowLeft size={20} strokeWidth={2.5} />
            </button>
            <div>
              <h3 className="text-2xl font-black text-slate-950 dark:text-white tracking-tight">
                {selectedMonthDetail ? t.transactionDetails : t.periodSummary}
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {selectedMonthDetail ? t.personExpenses : t.monthlyHistory}
              </p>
            </div>
          </div>

        </header>

        <div ref={budgetDetailScrollRef} className={`flex-1 overflow-y-auto custom-scrollbar ${selectedMonthDetail ? 'p-6 space-y-4' : 'px-3 pt-4 pb-[calc(1rem+var(--safe-area-inset-bottom))] sm:px-6'}`}>
          {!selectedMonthDetail ? (
            <div className="mx-auto max-w-2xl space-y-3">
              {[...monthlyBreakdown]
                .sort((a, b) => b.date.localeCompare(a.date))
                .map(item => {
                  const monthName = dateLabel(new Date(item.date + '-01'), { month: 'long', year: 'numeric' });
                  const isCurrent = item.date === currentMonth;
                  const isFuture = item.date > currentMonth;
                  const isExpanded = item.date === (expandedPeriod === undefined ? currentMonth : expandedPeriod);
                  const isOverLimit = item.total > totalLimit;
                  const usedPercent = totalLimit > 0 ? Math.max(0, (item.total / totalLimit) * 100) : 0;
                  const limitLabel = totalLimit > 0
                    ? t.periodLimitUsed.replace('{percent}', new Intl.NumberFormat(language, {
                      style: 'percent',
                      maximumFractionDigits: 0,
                    }).format(usedPercent / 100))
                    : t.periodNoLimit;

                  const progress = (
                    <span className={`mt-2.5 flex items-center gap-2 ${isExpanded ? 'mb-4 sm:gap-3' : ''}`}>
                      <span className={`h-1.5 flex-1 overflow-hidden rounded-full ${isExpanded ? 'bg-white/25' : 'bg-indigo-100 dark:bg-slate-800'}`} aria-hidden="true">
                        <span
                          className={`block h-full rounded-full ${isOverLimit ? 'bg-rose-400' : isExpanded ? 'bg-white' : 'bg-indigo-600'}`}
                          style={{ width: `${Math.min(usedPercent, 100)}%` }}
                        />
                      </span>
                      <span className={isExpanded ? 'text-xs font-medium text-indigo-100' : 'sr-only'}>
                        {limitLabel}
                      </span>
                    </span>
                  );
                  const warning = isOverLimit && (
                      <span className={`mt-2 flex items-center gap-1.5 text-xs font-bold ${isExpanded ? 'text-rose-200' : 'text-rose-700 dark:text-rose-300'}`}>
                        <AlertTriangle size={14} aria-hidden="true" />
                      {isFuture ? t.periodProjectedOverLimit : t.periodOverLimit}
                    </span>
                  );

                  return (
                    <div
                      key={item.date}
                      ref={isExpanded || (expandedPeriod === null && isCurrent) ? currentMonthRef : null}
                      className={`overflow-hidden rounded-2xl border shadow-sm ${
                        isExpanded
                          ? 'border-indigo-800 bg-gradient-to-br from-indigo-800 to-indigo-950 text-white'
                          : 'border-indigo-100 bg-white text-slate-950 hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-900 dark:text-white'
                      }`}
                    >
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-controls={`period-summary-${item.date}`}
                        onClick={() => setExpandedPeriod(isExpanded ? null : item.date)}
                        className={`block w-full text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-400 ${
                          isExpanded ? 'px-4 pt-4 sm:px-5 sm:pt-5' : 'p-3 sm:p-4'
                        }`}
                      >
                        <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className={`font-extrabold capitalize ${isExpanded ? 'text-xl sm:text-2xl' : 'text-sm sm:text-base'}`}>
                              {monthName}
                            </span>
                            {(isCurrent || isFuture) && (
                              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                                isExpanded ? 'bg-white/20 text-white' : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200'
                              }`}>
                                {isCurrent ? t.currentMonth : t.future}
                              </span>
                            )}
                          </span>
                          <span className="ml-auto flex items-center gap-1.5 font-extrabold tabular-nums sm:gap-2">
                            {!isExpanded && <span className="whitespace-nowrap text-sm sm:text-base">{money(item.total)}</span>}
                            {isExpanded ? <ChevronUp size={17} aria-hidden="true" /> : <ChevronDown size={17} aria-hidden="true" />}
                          </span>
                        </span>
                        {!isExpanded && progress}
                        {!isExpanded && warning}
                      </button>

                      <div id={`period-summary-${item.date}`} hidden={!isExpanded}>
                        {isExpanded && (
                          <div className="px-4 pb-4 sm:px-5 sm:pb-5">
                            <span className="mt-3 block">
                              <span className="block text-sm text-indigo-100">{t.periodTotalSpending}</span>
                              <span className="block break-words text-3xl font-black tracking-tight tabular-nums sm:text-4xl">
                                {money(item.total)}
                              </span>
                            </span>
                            {progress}
                            <span className="grid grid-cols-2 gap-2">
                              {activeUsers.map(user => {
                                const accountIds = new Set(reportAccounts.filter(account => account.userId === user.id).map(account => account.id));
                                const userMonthTotal = activeTransactions
                                  .filter(transaction => transaction.status === 1 && transaction.date.startsWith(item.date) && accountIds.has(transaction.accountId))
                                  .filter(isExpenseTransaction)
                                  .reduce((sum, transaction) => sum + transaction.amount, 0);

                                if (userMonthTotal === 0) return null;

                                return (
                                  <span key={user.id} className="min-w-0 rounded-xl bg-white/15 px-2.5 py-2 sm:px-3">
                                    <span className="flex items-center gap-1.5 text-xs font-semibold text-indigo-100">
                                      <UserRound size={14} aria-hidden="true" className="shrink-0" />
                                      <span className="truncate">{user.name}</span>
                                    </span>
                                    <span className="mt-0.5 block break-words text-sm font-extrabold tabular-nums sm:text-base">
                                      {money(userMonthTotal)}
                                    </span>
                                  </span>
                                );
                              })}
                            </span>
                            {warning}
                            <button
                              type="button"
                              onClick={() => setSelectedMonthDetail({
                                monthKey: item.date,
                                selectedUserId: activeUsers[0]?.id,
                                fromPeriodSummary: true,
                              })}
                              className="mt-3 flex w-full items-center justify-between gap-2 border-t border-white/25 pt-3 text-left text-sm font-bold focus-visible:outline-2 focus-visible:outline-indigo-300"
                            >
                              {t.transactionDetails}
                              <ChevronRight size={18} aria-hidden="true" className="shrink-0" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              {monthlyBreakdown.length === 0 && (
                <div className="text-center py-20 text-gray-400">
                  <div className="text-6xl mb-4 opacity-50">📊</div>
                  <p className="font-bold">Henüz işlem yok</p>
                  <p className="text-sm mt-1">İşlem ekledikçe dönem özetleri burada görünecek</p>
                </div>
              )}
            </div>
          ) : (
            // Transaction Detail View
            <>
              {/* Person Filter Tabs */}
              {activeUsers.length > 1 && (
              <div className="flex flex-wrap gap-2 mb-6 transition-colors">
                {activeUsers.map(u => {
                  const userAccs = reportAccounts.filter(a => a.userId === u.id).map(a => a.id);
                  const userMonthTotal = activeTransactions
                    .filter(t => t.status === 1 && t.date.startsWith(selectedMonthDetail.monthKey) && userAccs.includes(t.accountId))
                    .filter(isExpenseTransaction)
                    .reduce((acc, curr) => acc + curr.amount, 0);

                  const isSelected = selectedMonthDetail.selectedUserId === u.id;

                  return (
                    <button
                      key={u.id}
                      onClick={() => setSelectedMonthDetail({ ...selectedMonthDetail, selectedUserId: u.id })}
                      className={`flex-1 py-3 px-1 sm:px-4 rounded-[24px] text-sm font-bold transition-all duration-300 border ${isSelected
                        ? 'bg-indigo-600 text-white border-transparent shadow-lg shadow-indigo-200 dark:shadow-none translate-y-[-2px]'
                        : 'bg-white/50 dark:bg-slate-800/50 text-gray-500 border-gray-100 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800'
                        }`}
                    >
                      <div className="flex flex-col items-center gap-0.5">
                        <span className="text-[11px] uppercase tracking-wider opacity-80">{u.name}</span>
                        <span className={`text-[11px] leading-5 tracking-tight whitespace-nowrap ${isSelected ? 'text-white' : 'text-indigo-600 dark:text-indigo-400'}`}>
                          {money(userMonthTotal)}
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
              )}

              {/* Quick Add Button */}
              {isAuthorized(selectedMonthDetail.selectedUserId) && (
                <div className="mb-4">
                  <button
                    onClick={() => {
                      const userId = selectedMonthDetail.selectedUserId
                      setNewUser(userId)
                      handleUserChange(userId)

                      const now = new Date()
                      const currentMonthStr = now.toISOString().slice(0, 7)
                      if (selectedMonthDetail.monthKey === currentMonthStr) {
                        setDate(now.toISOString().split('T')[0])
                      } else {
                        setDate(selectedMonthDetail.monthKey + '-01')
                      }

                      setTransactionStep(1)
                      setAmount('')
                      setEditingTransaction(null)
                      setShowAddModal(true)
                    }}
                    className="w-full bg-gradient-to-r from-indigo-500 to-violet-500 rounded-2xl p-4 text-white shadow-lg shadow-indigo-200 dark:shadow-none hover:shadow-xl hover:scale-[1.01] active:scale-[0.99] transition-all flex items-center justify-center gap-2 group"
                  >
                    <Plus size={20} strokeWidth={2.5} className="group-hover:rotate-90 transition-transform duration-300" />
                    <span className="font-bold">{t.addExpense}</span>
                  </button>
                </div>
              )}

              {/* Transaction List */}
              <div className="space-y-3">
                {(() => {
                  const userAccs = reportAccounts.filter(a => a.userId === selectedMonthDetail.selectedUserId).map(a => a.id);
                  const transactions = activeTransactions
                    .filter(t => t.status === 1 && t.date.startsWith(selectedMonthDetail.monthKey) && userAccs.includes(t.accountId))
                    .filter(isExpenseTransaction)
                    .sort((a, b) => Number(b.type === 'cash') - Number(a.type === 'cash') || b.date.localeCompare(a.date));

                  if (transactions.length === 0) {
                    return (
                      <div className="text-center py-10 text-gray-400">
                        <p className="text-sm">{t.noExpense}</p>
                      </div>
                    )
                  }

                  return transactions.map(t => {
                    const account = reportAccounts.find(a => a.id === t.accountId);
                    const categoryMeta = getCategoryMeta(getStoredTransactionCategory(t), t.type);
                    const installment = isInstallmentPurchase(t) && !getRecurringTransactionLabel(t.type)
                    const expanded = installment && expandedInstallmentId === t.id
                    const description = getDisplayDescription(t.description)
                    return (
                      <div key={t.id} className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm hover:shadow-md transition-shadow">
                        <div className="flex justify-between items-start mb-2">
                          <div className="flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              {installment ? (
                                <button type="button" aria-expanded={expanded} aria-controls={`installment-ladder-${t.id}`}
                                  onClick={() => setExpandedInstallmentId(expanded ? null : t.id)}
                                  className="flex min-w-0 items-center gap-1.5 text-start text-sm font-bold text-indigo-700 dark:text-indigo-300">
                                  <span className="break-words">{description}</span>
                                  <ChevronDown size={16} aria-hidden="true" className={`shrink-0 transition-transform motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`} />
                                </button>
                              ) : <p className="font-bold text-gray-800 dark:text-white text-sm">{description}</p>}
                              {getRecurringTransactionLabel(t.type) && (
                                <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300 text-[9px] font-black uppercase tracking-wide border border-indigo-100 dark:border-indigo-800/50">{getRecurringTransactionLabel(t.type)}</span>
                              )}
                               {!isRefund(t) && <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wide border ${categoryMeta.className}`}>{categoryMeta.label}</span>}
                            </div>
                            <p className="text-xs text-gray-400 mt-1">{t.type === 'cash'
                              ? [language === 'en' ? 'Cash expense' : 'Nakit gider', activeUsers.find(u => u.id === account?.userId)?.name, dateLabel(t.date, { month: 'long', year: 'numeric' })].join(' · ')
                              : account?.name}</p>
                          </div>
                           <p className={`font-black text-sm whitespace-nowrap ml-2 ${getTransactionAmountClass(t)}`}>
                            {formatTransactionAmount(t)}
                          </p>
                        </div>
                        <div className="flex items-center justify-between mt-2">
                          <div className="flex items-center gap-2 text-xs text-gray-400">
                            <span>{dateLabel(t.date, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                            {t.type === 'taksitli' && <span className="px-2 py-0.5 bg-purple-100 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400 rounded-full font-bold">Taksitli</span>}
                          </div>
                          {t.type === 'cash' ? <button type="button" className="text-xs font-bold text-indigo-600 dark:text-indigo-300" onClick={() => {
                            setExtractMonth(selectedMonthDetail.monthKey)
                            setExtractFilterUser(selectedMonthDetail.selectedUserId)
                            setSelectedMonthDetail(null)
                            setCurrentView('economy')
                            setShowExtractModal(true)
                          }}>{language === 'en' ? 'Edit in statement' : 'Ekstre’den düzenle'}</button> :
                          <div className="flex items-center gap-1">
                             {!isRefund(t) && <button
                              onClick={() => handleEditTransaction(t)}
                              className="p-2 rounded-xl bg-gray-50 dark:bg-slate-700 text-gray-400 dark:text-gray-300 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                            >
                               <Edit2 size={16} />
                             </button>}
                             {account && isInstallmentPurchase(t) && isAuthorized(account.userId) && (
                               <button type="button" aria-label={refundCopy.add}
                                 onClick={() => openInstallmentRefund(t, account)}
                                 className="rounded-xl bg-indigo-50 p-2 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-900/30 dark:text-indigo-300">
                                 <Undo2 size={16} aria-hidden="true" />
                               </button>
                             )}
                            <button
                              onClick={() => handleDeleteTransaction(t.id)}
                              className="p-2 rounded-xl bg-gray-50 dark:bg-slate-700 text-gray-400 dark:text-gray-300 hover:bg-red-50 dark:hover:bg-red-900/30 hover:text-red-600 dark:hover:text-red-400 transition-colors"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>}
                        </div>
                        {expanded && (
                          <div id={`installment-ladder-${t.id}`} aria-label={language === 'en' ? 'Installment timeline' : 'Taksit Merdiveni'}>
                            <InstallmentLadder ladder={getInstallmentLadder(t, activeTransactions, getDisplayDescription)}
                              currentMonth={formatDateKey(getIstanbulToday()).slice(0, 7)} selectedMonth={selectedMonthDetail.monthKey}
                              dateLabel={dateLabel} money={money} language={language} />
                          </div>
                        )}
                      </div>
                    )
                  })
                })()}
              </div>
            </>
          )}
        </div>

        {showReminderModal && (
          <ReminderModal
            events={upcomingEvents}
            onClose={() => setShowReminderModal(false)}
            language={language}
          />
        )}

        {showSubscriptionModal && (
          <div className="absolute inset-0 z-[110] flex items-end sm:items-center justify-center pointer-events-none">
            <div className="fixed inset-0 bg-gray-900/40 backdrop-blur-md pointer-events-auto transition-opacity" onClick={() => setShowSubscriptionModal(false)}></div>
            <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full sm:w-[420px] max-h-[90vh] rounded-t-[40px] sm:rounded-[40px] p-6 sm:p-8 relative z-10 animate-slide-up shadow-2xl flex flex-col pointer-events-auto border border-white/50 dark:border-slate-800/50 transition-colors">
              <div className="w-16 h-1.5 bg-gray-300/50 rounded-full mx-auto mb-8 sm:hidden"></div>
              <div className="flex justify-between items-center mb-6">
                <div>
                <h3 className="text-2xl font-black text-gray-800 dark:text-white tracking-tight transition-colors">{t.recurringPayments}</h3>
                <p className="text-sm text-gray-500 font-medium">{language === 'en' ? 'Automatically write subscriptions, loans, and fixed expenses' : 'Abonelik, kredi ve sabit giderleri otomatik yaz'}</p>
                </div>
                <button onClick={() => setShowSubscriptionModal(false)} className="w-10 h-10 rounded-full bg-gray-50 dark:bg-slate-800 flex items-center justify-center text-gray-400 font-bold text-xl hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors">x</button>
              </div>

              <div className="overflow-y-auto custom-scrollbar pr-1">
              <form onSubmit={handleAddSubscription} className="space-y-4 mb-6">
                <div className="bg-gray-100/50 dark:bg-slate-800 p-1.5 rounded-2xl grid grid-cols-2 gap-1 border border-gray-100 dark:border-slate-700 transition-colors">
                  {Object.entries(recurringPaymentTypes).map(([key, item]) => (
                    <button key={key} type="button" onClick={() => setSubscriptionPaymentType(key)} className={`py-3 px-2 rounded-xl text-[11px] font-bold transition-all duration-300 ${subscriptionPaymentType === key ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-sm scale-[1.02]' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'}`}>
                      {item.shortLabel}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="col-span-2">
                    <label className="block text-xs font-bold text-gray-400 mb-2 uppercase tracking-wide pl-2">{t.paymentName}</label>
                    <input type="text" className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" placeholder={subscriptionPaymentType === 'debt' ? (language === 'en' ? 'Mortgage, car loan...' : 'Ev kredisi, araç kredisi...') : (language === 'en' ? 'Netflix, rent, dues...' : 'Netflix, kira, aidat...')} value={subscriptionName} onChange={e => setSubscriptionName(e.target.value)} />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs font-bold text-gray-400 mb-2 uppercase tracking-wide pl-2">{t.monthlyAmount}</label>
                    <input type="number" inputMode="decimal" step="0.01" className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" placeholder="0" value={subscriptionAmount} onChange={e => setSubscriptionAmount(e.target.value)} />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs font-bold text-gray-400 mb-2 uppercase tracking-wide pl-2">{t.paymentDay}</label>
                    <input type="number" min="1" max="28" inputMode="numeric" className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" placeholder="15" value={subscriptionDueDay} onChange={e => setSubscriptionDueDay(e.target.value)} />
                  </div>
                  {subscriptionPaymentType === 'debt' && (
                    <>
                      <div>
                        <label className="block text-xs font-bold text-gray-400 mb-2 uppercase tracking-wide pl-2">{t.totalInstallments}</label>
                        <input type="number" min="1" inputMode="numeric" className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" placeholder="120" value={subscriptionTotalInstallments} onChange={e => setSubscriptionTotalInstallments(e.target.value)} />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-gray-400 mb-2 uppercase tracking-wide pl-2">{t.paid}</label>
                        <input type="number" min="0" inputMode="numeric" className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all" placeholder="0" value={subscriptionPaidInstallments} onChange={e => setSubscriptionPaidInstallments(e.target.value)} />
                      </div>
                    </>
                  )}
                </div>

                  <div className="bg-gray-100/50 dark:bg-slate-800 p-1.5 rounded-2xl flex flex-wrap gap-1 border border-gray-100 dark:border-slate-700 transition-colors">
                    {authorizedUsers.map(u => (
                      <button key={u.id} type="button" onClick={() => handleSubscriptionUserChange(u.id)} className={`flex-1 py-3 rounded-xl text-sm font-bold transition-all duration-300 ${subscriptionUser === u.id ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-sm scale-[1.02]' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'}`}>{u.name}</button>
                    ))}
                  </div>

                  <div>
                  <label className="block text-xs font-bold text-gray-400 mb-2 uppercase tracking-wide pl-2">{t.account}</label>
                    <select className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 appearance-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all cursor-pointer" value={subscriptionAccount} onChange={e => setSubscriptionAccount(e.target.value)}>
                    {activeAccounts.length === 0 && <option value="">{t.selectCardFirst}</option>}
                      {(activeAccounts.filter(a => a.userId === subscriptionUser).length > 0 ? activeAccounts.filter(a => a.userId === subscriptionUser) : activeAccounts).map(acc => (
                        <option key={acc.id} value={acc.id}>{acc.name}</option>
                      ))}
                    </select>
                  </div>

                  <button type="submit" className="w-full bg-gray-900 dark:bg-white text-white dark:text-gray-900 py-4 rounded-2xl font-bold shadow-xl shadow-gray-200 dark:shadow-slate-800 active:scale-[0.98] transition-all hover:bg-black dark:hover:bg-gray-200 flex items-center justify-center gap-2">
                    <Plus size={18} />
                  <span>{t.addPayment}</span>
                  </button>
                </form>

                <div className="space-y-3">
                  {subscriptions.filter(item => item.status !== 0).map(item => {
                    const account = activeAccounts.find(acc => acc.id === item.accountId)
                    const paymentType = getRecurringPaymentType(item)
                    const installmentInfo = getRecurringInstallmentInfo(item)
                    return (
                      <div key={item.id} className="bg-gray-50 dark:bg-slate-800 rounded-2xl p-4 border border-gray-100 dark:border-slate-700 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-black text-gray-800 dark:text-white truncate">{item.name}</p>
                        <p className="text-[11px] font-bold text-gray-400">{paymentType.label} - {account?.name || t.noAccount} - {t.everyMonth} {item.dueDay || 15}</p>
                          {installmentInfo && (
                            <p className="text-[11px] font-bold text-gray-500 dark:text-gray-300 mt-1">
                              {installmentInfo.nextInstallment}/{installmentInfo.total} taksit - Kalan {installmentInfo.remainingAfterThisMonth} - {money(installmentInfo.remainingDebt, { maximumFractionDigits: 0 })}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-sm font-black text-indigo-600 dark:text-indigo-400">{money(item.amount)}</span>
                          <button type="button" onClick={() => handleDeleteSubscription(item.id)} className="w-9 h-9 rounded-xl bg-red-50 dark:bg-red-900/20 text-red-500 flex items-center justify-center hover:bg-red-100 dark:hover:bg-red-900/30 transition-colors">
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                    )
                  })}
                  {subscriptions.filter(item => item.status !== 0).length === 0 && null}
                </div>
              </div>
            </div>
          </div>
        )}

        {showAddModal && (
          <div className="absolute inset-0 z-[110] flex items-end sm:items-center justify-center pointer-events-none">
            <div className="fixed inset-0 bg-gray-900/40 backdrop-blur-md pointer-events-auto transition-opacity" onClick={() => { setShowAddModal(false); setTransactionStep(1); setAmount(''); setInstallmentAmountMode('total'); setEditingTransaction(null); }}></div>
            <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full sm:w-[420px] h-[92vh] md:h-[85vh] md:max-h-[850px] rounded-t-[40px] sm:rounded-[40px] p-6 sm:p-8 relative z-10 animate-slide-up shadow-2xl flex flex-col pointer-events-auto border border-white/50 dark:border-slate-800/50 transition-colors overflow-x-hidden">
              <div className="w-16 h-1.5 bg-gray-300/50 rounded-full mx-auto mb-8 sm:hidden"></div>
              <div className="flex justify-between items-center mb-6">
                <div>
                  <h3 className="text-2xl font-black text-gray-800 dark:text-white tracking-tight transition-colors">{editingTransaction ? t.editTransaction : t.newTransaction}</h3>
                  <p className="text-sm text-gray-500 font-medium">{transactionStep === 1 ? t.enterAmount : t.setDetails}</p>
                </div>
                <button onClick={() => { setShowAddModal(false); setTransactionStep(1); setAmount(''); setInstallmentAmountMode('total'); setEditingTransaction(null); }} className="w-10 h-10 rounded-full bg-gray-50 dark:bg-slate-800 flex items-center justify-center text-gray-400 font-bold text-xl hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors">✕</button>
              </div>
              <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
                <div className="flex-1 overflow-y-auto overflow-x-hidden custom-scrollbar pr-1">
                  {transactionStep === 1 ? (
                    <div className="flex-1 flex flex-col justify-center mb-6 py-12">
                      <div className="relative">
                        <span className="absolute left-6 top-1/2 -translate-y-1/2 text-gray-400 text-4xl font-light">{'\u20BA'}</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          className="w-full pl-14 pr-6 py-8 text-6xl font-black text-gray-800 dark:text-white bg-white dark:bg-slate-800 shadow-inner rounded-[40px] border border-gray-100 dark:border-slate-700 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 transition-all outline-none text-center placeholder-gray-200 dark:placeholder-slate-700"
                          placeholder="0"
                          value={amount}
                          onChange={e => setAmount(e.target.value)}
                          autoFocus
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (amount) { e.target.blur(); setTransactionStep(2); } } }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="animate-slide-up space-y-6">
                      <div className="flex flex-wrap items-center gap-2 mb-4" onClick={() => setTransactionStep(1)}>
                        <span className="text-3xl font-black text-indigo-600 dark:text-indigo-400">{money(parseMoneyInput(amount) || 0)}</span>
                        {isInstallment && (
                          <span className="text-[10px] bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300 px-2 py-1 rounded-lg font-black uppercase">
                            {installmentAmountMode === 'monthly' ? 'Taksit Tutarı' : 'Toplam Tutar'}
                          </span>
                        )}
                        <span className="text-xs bg-gray-100 dark:bg-slate-800 text-gray-500 dark:text-gray-400 px-2 py-1 rounded-lg font-bold cursor-pointer hover:bg-gray-200 dark:hover:bg-slate-700 transition-colors">Düzenle</span>
                      </div>
                      <div className="mb-6">
                        <label className="block text-xs font-bold text-gray-400 mb-2.5 uppercase tracking-wide pl-2">Tarih</label>
                        <div className="flex items-center gap-2">
                          <input id="date-input-1" type="date" className="flex-1 p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all placeholder-gray-400 dark:placeholder-gray-500" value={date} onChange={e => setDate(e.target.value)} />
                          <button type="button" onClick={() => document.getElementById('date-input-1').showPicker()} className="w-12 h-12 flex items-center justify-center bg-indigo-50 dark:bg-indigo-900/30 text-indigo-500 dark:text-indigo-400 rounded-2xl border border-indigo-100 dark:border-indigo-900/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 active:scale-95 transition-all shrink-0">
                            <Calendar size={20} />
                          </button>
                        </div>
                      </div>
                      <div className="bg-gray-100/50 dark:bg-slate-800 p-1.5 rounded-2xl flex flex-wrap gap-1 mb-6 border border-gray-100 dark:border-slate-700 transition-colors">
                        {activeUsers.map(u => (
                          <button key={u.id} type="button" onClick={() => handleUserChange(u.id)} className={`flex-1 py-3 rounded-xl text-sm font-bold transition-all duration-300 ${newUser === u.id ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-sm scale-[1.02]' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'}`}>{u.name}</button>
                        ))}
                      </div>
                      <div className="space-y-6 mb-6">
                        <div>
                          <label className="block text-xs font-bold text-gray-400 mb-2.5 uppercase tracking-wide pl-2">Hesap</label>
                          <div className="relative">
                            <select className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 appearance-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all cursor-pointer" value={newAccount} onChange={e => setNewAccount(e.target.value)}>
                              {activeAccounts.filter(a => a.userId === newUser).map(acc => (
                                <option key={acc.id} value={acc.id}>{acc.name}</option>
                              ))}
                            </select>
                            <div className="absolute right-5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none text-xs">▼</div>
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-gray-400 mb-2.5 uppercase tracking-wide pl-2">Açıklama</label>
                          <input type="text" className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all placeholder-gray-300 dark:placeholder-gray-600" placeholder="Örn: Market alışverişi" value={description} onChange={e => { setDescription(e.target.value); if (!categoryTouched) setTransactionCategory(inferTransactionCategory(e.target.value)); }} />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-gray-400 mb-2.5 uppercase tracking-wide pl-2">{language === 'en' ? 'Category' : 'Kategori'}</label>
                          <div className="flex gap-2 overflow-x-auto custom-scrollbar pb-1">
                            {expenseCategories.map(category => {
                              const isSelected = transactionCategory === category.id
                              return (
                                <button
                                  key={category.id}
                                  type="button"
                                  onClick={() => { setTransactionCategory(category.id); setCategoryTouched(true); }}
                                  className={`px-3 py-2 rounded-2xl text-xs font-black border whitespace-nowrap transition-all ${isSelected ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : 'bg-gray-50 dark:bg-slate-800 text-gray-500 dark:text-gray-300 border-gray-100 dark:border-slate-700'}`}
                                >
                                  {language === 'en' ? category.en : category.tr}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      </div>
                      <div className="mb-6">
                        <div className={`flex items-center justify-between p-3.5 rounded-2xl border cursor-pointer transition-all duration-300 ${isInstallment ? 'bg-indigo-50 dark:bg-indigo-900/20 border-indigo-200 dark:border-indigo-800' : 'bg-gray-50 dark:bg-slate-800 border-gray-200 dark:border-slate-700 hover:bg-gray-100 dark:hover:bg-slate-700'}`} onClick={() => setIsInstallment(!isInstallment)}>
                          <div className="flex items-center gap-2.5">
                            <div className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors shrink-0 ${isInstallment ? 'bg-indigo-100 dark:bg-indigo-900 text-indigo-600 dark:text-indigo-400' : 'bg-gray-200 dark:bg-slate-700 text-gray-500 dark:text-gray-400'}`}><Calendar size={16} /></div>
                            <span className={`text-sm font-bold whitespace-nowrap ${isInstallment ? 'text-indigo-900 dark:text-indigo-300' : 'text-gray-600 dark:text-gray-400'}`}>Taksitlendir</span>
                          </div>
                          <div className={`w-12 h-7 rounded-full p-0.5 transition-colors duration-300 shrink-0 ${isInstallment ? 'bg-indigo-600' : 'bg-gray-300'}`}>
                            <div className={`bg-white w-6 h-6 rounded-full shadow-sm transform transition-transform duration-300 ${isInstallment ? 'translate-x-5' : 'translate-x-0'}`}></div>
                          </div>
                        </div>
                        {isInstallment && (
                          <div className="mt-6 animate-slide-up">
                            <div className="bg-gray-100/50 dark:bg-slate-800/70 p-1.5 rounded-2xl flex gap-1 mb-4 border border-gray-100 dark:border-slate-700">
                              {[
                                { key: 'total', label: 'Toplam Tutar' },
                                { key: 'monthly', label: 'Taksit Tutarı' }
                              ].map(option => (
                                <button
                                  key={option.key}
                                  type="button"
                                  onClick={() => setInstallmentAmountMode(option.key)}
                                  className={`flex-1 py-3 px-2 rounded-xl text-xs font-black transition-all ${installmentAmountMode === option.key
                                    ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-sm'
                                    : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'
                                    }`}
                                >
                                  {option.label}
                                </button>
                              ))}
                            </div>

                            <div className="grid grid-cols-5 gap-1.5 sm:gap-2 mb-4">
                              {[2, 3, 6, 9, 12].map(count => (
                                <button
                                  key={count}
                                  type="button"
                                  onClick={() => setInstallmentCount(count)}
                                  className={`py-3 px-1.5 rounded-2xl transition-all duration-300 flex items-center justify-center gap-1 border-2 ${installmentCount === count
                                    ? 'border-indigo-600 bg-indigo-600 text-white shadow-lg shadow-indigo-200 dark:shadow-indigo-900/40 scale-105 z-10'
                                    : 'border-gray-100 dark:border-slate-800 bg-gray-50/30 dark:bg-slate-800/30 text-gray-500 dark:text-gray-400 hover:border-gray-200 dark:hover:border-slate-700'
                                    }`}
                                >
                                  <span className="text-base font-black tracking-tight">{count}</span>
                                  <span className="text-[10px] font-bold opacity-80 mt-0.5">ay</span>
                                </button>
                              ))}
                            </div>

                            <div className="flex items-center justify-center gap-3 mb-6">
                              <div className="h-px bg-gray-100 dark:bg-slate-800 flex-1"></div>
                              <div className="relative w-32">
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  placeholder="Diğer Seçim"
                                  value={![2, 3, 6, 9, 12].includes(installmentCount) && installmentCount > 0 ? installmentCount : ''}
                                  onChange={(e) => setInstallmentCount(parseInt(e.target.value) || 0)}
                                  className={`w-full py-2 px-3 rounded-xl text-center text-sm font-black border-2 outline-none transition-all placeholder:text-[10px] placeholder:font-bold ${![2, 3, 6, 9, 12].includes(installmentCount) && installmentCount > 0
                                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400 shadow-sm pr-7'
                                    : 'border-gray-100 dark:border-slate-800 bg-transparent text-gray-400 focus:border-indigo-300'
                                    }`}
                                />
                                {![2, 3, 6, 9, 12].includes(installmentCount) && installmentCount > 0 && (
                                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-indigo-400 pointer-events-none animate-fade-in">ay</span>
                                )}
                              </div>
                              <div className="h-px bg-gray-100 dark:bg-slate-800 flex-1"></div>
                            </div>
                            {amount && !isNaN(parseMoneyInput(amount)) && installmentCount > 0 && (
                              <div className="bg-white/50 dark:bg-slate-800/50 p-6 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm backdrop-blur-sm">
                                <div className="space-y-4">
                                  <div className="flex justify-between items-baseline">
                                    <span className="text-gray-500 dark:text-gray-400 text-sm font-medium">Aylık Ödeme</span>
                                    <div className="text-right">
                                      <span className="text-2xl font-black text-gray-900 dark:text-white tracking-tighter">
                                        {money(installmentAmountMode === 'monthly' ? parseMoneyInput(amount) : parseMoneyInput(amount) / installmentCount)}
                                      </span>
                                    </div>
                                  </div>
                                  <div className="h-px bg-gray-100 dark:bg-slate-700 w-full"></div>
                                  <div className="flex justify-between items-center">
                                    <span className="text-gray-400 dark:text-gray-500 text-xs font-medium">Toplam Tutar</span>
                                    <span className="text-gray-600 dark:text-gray-400 font-bold text-sm">
                                      {money(installmentAmountMode === 'monthly' ? parseMoneyInput(amount) * installmentCount : parseMoneyInput(amount))}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
                <div className="pt-6 border-t border-gray-100 dark:border-slate-800 mt-auto">
                  {transactionStep === 1 ? (
                    <button
                      type="button"
                      onClick={(e) => { if (amount) { document.activeElement?.blur(); setTransactionStep(2); } }}
                      className={`w-full py-5 rounded-2xl font-bold text-lg shadow-xl transition-all flex items-center justify-center gap-2 group ${amount ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 shadow-gray-200 dark:shadow-slate-700 hover:bg-black dark:hover:bg-gray-200 active:scale-[0.98]' : 'bg-gray-100 dark:bg-slate-800 text-gray-400 cursor-not-allowed'}`}
                      disabled={!amount}
                    >
                      <span>Devam Et</span>
                      <ArrowRight size={18} className="group-hover:translate-x-1 transition-transform" />
                    </button>
                  ) : (
                    <div className="flex gap-3">
                      <button type="button" onClick={() => setTransactionStep(1)} className="bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-gray-300 px-6 rounded-2xl font-bold text-lg hover:bg-gray-200 dark:hover:bg-slate-700 transition-colors"><ArrowLeft size={18} /></button>
                      <button type="submit" className="flex-1 bg-gray-900 dark:bg-white text-white dark:text-gray-900 py-5 rounded-2xl font-bold text-lg shadow-xl shadow-gray-200 dark:shadow-slate-800 active:scale-[0.98] transition-all hover:bg-black dark:hover:bg-gray-200 flex items-center justify-center gap-2 group">
                        <span>Kaydet</span>
                        <ArrowRight size={18} className="group-hover:translate-x-1 transition-transform" />
                      </button>
                    </div>
                  )}
                </div>
              </form>
            </div>
          </div>
        )}

        {installmentDeleteChoice && (
          <div className="absolute inset-0 z-[120] flex items-center justify-center p-4">
            <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-md transition-all" onClick={dismissTransactionDelete}></div>
            <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full max-w-[380px] rounded-[40px] p-8 relative z-10 animate-scale-up shadow-2xl border border-white/50 dark:border-slate-800/50">
              <div className="text-center mb-7">
                <div className="w-20 h-20 bg-amber-100 dark:bg-amber-900/30 rounded-full flex items-center justify-center mx-auto mb-4"><AlertTriangle size={40} className="text-amber-500" /></div>
                <h3 className="text-2xl font-black text-gray-800 dark:text-white mb-3">Diğer taksitler de silinsin mi?</h3>
                <p className="text-base text-gray-600 dark:text-gray-400 leading-relaxed">Bu planın diğer {installmentDeleteChoice.relatedIds.length - 1} taksiti de silinebilir.</p>
              </div>
              <div className="space-y-3">
                <button onClick={() => confirmInstallmentDeleteChoice(true)} className="w-full bg-gradient-to-r from-red-600 to-red-500 text-white py-4 rounded-2xl font-bold shadow-lg hover:shadow-xl transition-all active:scale-95">Evet, tüm taksitleri sil</button>
                <button onClick={() => confirmInstallmentDeleteChoice(false)} className="w-full bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 py-4 rounded-2xl font-bold transition-all hover:bg-amber-100 dark:hover:bg-amber-900/30">Hayır, sadece bunu sil</button>
                <button onClick={dismissTransactionDelete} className="w-full bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-gray-300 py-3 rounded-2xl font-bold transition-all hover:bg-gray-200 dark:hover:bg-slate-700">{t.cancel}</button>
              </div>
            </div>
          </div>
        )}

        {refundPurchase && (
          <InstallmentRefundModal
            purchase={refundPurchase}
            today={formatDateKey(getIstanbulToday())}
            copy={refundCopy}
            money={money}
            dateLabel={dateLabel}
            onSave={saveInstallmentRefund}
            onClose={() => setRefundPurchase(null)}
          />
        )}

        {showDeleteConfirmModal && !showIncomeModal && (
          <div className="absolute inset-0 z-[110] flex items-center justify-center p-4">
            <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-md transition-all" onClick={() => setShowDeleteConfirmModal(false)}></div>
            <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full max-w-[360px] rounded-[40px] p-8 relative z-10 animate-scale-up shadow-2xl border border-white/50 dark:border-slate-800/50">
              <div className="text-center mb-8">
                <div className="w-20 h-20 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center mx-auto mb-4"><Trash2 size={40} className="text-red-500" /></div>
                <h3 className="text-2xl font-black text-gray-800 dark:text-white mb-3">{language === 'en' ? 'Delete Transaction?' : 'İşlemi Sil?'}</h3>
                <p className="text-base text-gray-600 dark:text-gray-400 leading-relaxed">{language === 'en' ? 'Are you sure you want to delete this transaction?' : 'Bu işlemi silmek istediğinize emin misiniz?'}</p>
              </div>
              <div className="flex gap-3">
                <button onClick={() => setShowDeleteConfirmModal(false)} className="flex-1 bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-gray-300 py-4 rounded-2xl font-bold transition-all hover:bg-gray-200 dark:hover:bg-slate-700">{t.cancel}</button>
                <button onClick={confirmDeleteTransaction} className="flex-1 bg-gradient-to-r from-red-600 to-red-500 text-white py-4 rounded-2xl font-bold shadow-lg hover:shadow-xl transition-all active:scale-95">{t.delete}</button>
              </div>
            </div>
          </div>
        )}

        {showSuccessModal && (
          <div className="absolute inset-0 z-[110] flex items-center justify-center p-4">
            <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-md transition-all" onClick={() => setShowSuccessModal(false)}></div>
            <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full max-w-[360px] rounded-[40px] p-8 relative z-10 animate-scale-up shadow-2xl border border-white/50 dark:border-slate-800/50">
              <div className="text-center mb-6">
                <div className="w-20 h-20 bg-green-100 dark:bg-green-900/30 rounded-full flex items-center justify-center mx-auto mb-4 animate-bounce"><CheckCircle size={48} className="text-green-500" strokeWidth={2.5} /></div>
                <h3 className="text-2xl font-black text-gray-800 dark:text-white mb-3">Başarılı!</h3>
                <p className="text-base text-gray-600 dark:text-gray-400 leading-relaxed">{successMessage}</p>
              </div>
              <button onClick={() => setShowSuccessModal(false)} className="w-full bg-gradient-to-r from-green-600 to-green-500 text-white py-4 rounded-2xl font-bold shadow-lg hover:shadow-xl transition-all active:scale-95">Tamam</button>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#F2F4F8] dark:bg-slate-950 transition-colors duration-300 flex items-center justify-center p-0 sm:p-8 font-sans relative overflow-hidden">
      {/* Background Blobs - Wrapped in a constrained container to prevent horizontal scroll */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
        <div className="absolute top-[-10%] left-[-10%] w-[500px] h-[500px] bg-purple-300/30 dark:bg-purple-900/20 rounded-full blur-[100px] animate-fade-in"></div>
        <div className="absolute bottom-[-10%] right-[-10%] w-[500px] h-[500px] bg-indigo-300/30 dark:bg-indigo-900/20 rounded-full blur-[100px] animate-fade-in delay-100"></div>
      </div>

      <div className="w-full max-w-[480px] md:max-w-[760px] bg-[#F8FAFC] dark:bg-slate-900 h-screen md:h-[92vh] md:max-h-[1000px] md:rounded-[40px] shadow-2xl overflow-hidden relative flex flex-col md:border-[8px] md:border-white dark:md:border-slate-800 ring-1 ring-black/5 z-10 transition-colors duration-300">

        {/* Pull to Refresh Indicator */}
        <div
          className="absolute w-full flex items-center justify-center pointer-events-none z-50 transition-all duration-300 ease-out"
          style={{
            height: isRefreshing ? '60px' : `${Math.min(pullMoveY, 100)}px`,
            opacity: pullMoveY > 0 || isRefreshing ? 1 : 0,
            top: isRefreshing ? '20px' : '0px'
          }}
        >
          {isRefreshing ? (
            <div className="bg-white dark:bg-slate-800 rounded-full p-2 shadow-lg border border-gray-100 dark:border-slate-700 animate-spin">
              <Loader2 size={24} className="text-indigo-600 dark:text-indigo-400" />
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-800 rounded-full p-2 shadow-lg border border-gray-100 dark:border-slate-700" style={{ transform: `rotate(${pullMoveY * 2}deg)` }}>
              <ArrowRight size={24} className="text-indigo-600 dark:text-indigo-400 rotate-90" />
            </div>
          )}
        </div>

        <div
          ref={scrollContainerRef}
          onTouchStart={showUpcomingPaymentsModal ? undefined : handleTouchStart}
          onTouchMove={showUpcomingPaymentsModal ? undefined : handleTouchMove}
          onTouchEnd={showUpcomingPaymentsModal ? undefined : handleTouchEnd}
          className={`relative z-10 flex-1 flex flex-col custom-scrollbar ${showUpcomingPaymentsModal ? 'overflow-hidden' : 'overflow-y-auto'}`}
          style={{
            transform: isRefreshing ? 'translateY(60px)' : (pullMoveY > 0 ? `translateY(${Math.min(pullMoveY * 0.4, 80)}px)` : 'translateY(0)'),
            transition: isRefreshing ? 'transform 0.3s ease-out' : 'transform 0.1s linear',
            overscrollBehaviorY: 'none'
          }}
        >

          <header className="px-3 sm:px-6 md:px-8 pt-[calc(1rem+var(--safe-area-inset-top))] pb-3 sticky top-0 z-20 bg-[#F2F4F8]/80 dark:bg-slate-900/80 backdrop-blur-md transition-colors duration-300">
            {/* Header: Status Indicators & Days Left */}
            <div className="flex items-center justify-between gap-1.5 sm:gap-2">

              <div className="flex min-w-0 items-center gap-1 sm:gap-2 md:gap-3">
                <button
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    setCurrentView('welcome')
                  }}
                  className="w-10 h-10 shrink-0 bg-white dark:bg-slate-800 shadow-sm rounded-xl flex items-center justify-center border border-gray-100 dark:border-slate-700 text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-all active:scale-95"
                  title={t.back}
                >
                  <ArrowLeft size={20} strokeWidth={2.5} />
                </button>

                <button
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    setIsMenuOpen((open) => {
                      if (!open) {
                        requestAnimationFrame(() => {
                          scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
                        })
                      }
                      return !open
                    })
                  }}
                  className={`w-10 h-10 shrink-0 shadow-sm rounded-xl flex items-center justify-center border transition-all active:scale-95 ${isMenuOpen ? 'bg-indigo-600 border-indigo-600 text-white shadow-indigo-200' : 'bg-white dark:bg-slate-800 border-gray-100 dark:border-slate-700 text-gray-500 dark:text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-400'}`}
                  title={t.menu}
                >
                  <Menu size={20} strokeWidth={2.5} />
                </button>

                <button
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.preventDefault()
                    event.stopPropagation()
                    setTransactionStep(1)
                    setEditingTransaction(null)
                    setAmount('')
                    setShowAddModal(true)
                  }}
                  className="min-h-10 min-w-0 px-1.5 sm:px-2 md:px-3 bg-indigo-600 shadow-lg shadow-indigo-100 dark:shadow-none rounded-xl flex items-center justify-center gap-1.5 text-white hover:bg-indigo-700 transition-all active:scale-95"
                  title={t.addExpense}
                >
                  <Plus size={16} strokeWidth={3} className="shrink-0" />
                  <span className="min-w-0 text-[10px] font-black uppercase leading-tight tracking-tight">{t.addExpense}</span>
                </button>
              </div>


              {(() => {
                const now = new Date();
                const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
                const daysLeft = lastDay.getDate() - now.getDate();
                return (
                  <div className="flex shrink-0 items-center gap-1 sm:gap-2">
                    {upcomingPayments.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowUpcomingPaymentsModal(true)}
                        aria-label={`${t.upcomingPayments} (${upcomingPayments.length})`}
                        className="relative grid h-10 w-8 place-items-center sm:w-10 rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"
                      >
                        <Bell size={18} />
                        <span aria-hidden="true" className="absolute right-0 top-0 min-w-4 rounded-full bg-amber-700 px-1 text-center text-[10px] font-bold leading-4 text-white">{upcomingPayments.length}</span>
                      </button>
                    )}
                  <div className="bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 px-2 md:px-3 py-1.5 rounded-xl border border-indigo-100 dark:border-indigo-800/50 flex flex-col items-end shadow-sm shrink-0">
                    <span className="max-w-[5rem] text-right text-[9px] font-bold leading-tight mb-0.5">{t.daysToNewPeriod}</span>
                    <span className="text-xs font-black leading-none">{daysLeft === 0 ? t.tomorrow : `${daysLeft} ${t.days}`}</span>
                  </div>
                  </div>
                );
              })()}



            </div>
          </header>

          {/* Top Menu Grid */}
          {isMenuOpen && (
            <div className="mx-4 sm:mx-6 mb-5 p-4 sm:p-6 bg-white dark:bg-slate-800 rounded-3xl shadow-xl border border-white dark:border-slate-700 animate-in fade-in slide-in-from-top-4 duration-300">
              <div className="flex justify-between items-center mb-3 px-1">
                <h3 className="text-sm font-bold text-slate-700 dark:text-slate-200 uppercase tracking-widest">{t.quickActions}</h3>
                <button
                  onClick={() => {
                    setReorderMode(!reorderMode)
                    setSwapSource(null)
                  }}
                  className={`text-[10px] font-black uppercase tracking-wider px-3 py-1.5 rounded-xl transition-all ${reorderMode ? 'bg-indigo-600 text-white shadow-lg' : 'bg-gray-100 dark:bg-slate-800 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200'}`}
                >
                  {reorderMode ? t.done : t.edit}
                </button>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 sm:gap-4 justify-items-center">
                {menuOrder.map(itemId => {
                  const isSelected = swapSource === itemId;
                  const isShake = reorderMode && !swapSource;

                  const handleMenuClick = () => {
                    if (reorderMode) {
                      if (!swapSource) {
                        setSwapSource(itemId)
                      } else {
                        if (swapSource === itemId) {
                          setSwapSource(null)
                        } else {
                          const newOrder = [...menuOrder]
                          const idx1 = newOrder.indexOf(swapSource)
                          const idx2 = newOrder.indexOf(itemId)
                          newOrder[idx1] = itemId
                          newOrder[idx2] = swapSource
                          setMenuOrder(newOrder)
                          setSwapSource(null)
                        }
                      }
                    } else {
                      switch (itemId) {
                        case 'limit': setLimitModalUser(activeUsers[0]?.id); setShowLimitModal(true); break;
                        case 'future': setSelectedMonthDetail(null); setCurrentView('budgetDetail'); break;
                        case 'cashflow': setCurrentView('cashflow'); break;
                        case 'paymentCalendar': setCurrentView('paymentCalendar'); break;
                        case 'cards': setShowCardsModal(true); break;
                        case 'reset': handleResetAllData(); break;
                        case 'extract': setExtractFilterUser(null); setExtractMonth(currentMonth); setShowExtractModal(true); break;
                        case 'portfolio': handleOpenPortfolio(); break;
                        case 'feedback': setShowFeedbackModal(true); break;
                        case 'settings': setShowSettingsModal(true); break;
                      }
                    }
                  }

                  let label, IconComponent, colorClass, borderColorClass;
                  switch (itemId) {
                    case 'limit': label = 'Limit'; IconComponent = Gauge; break;
                    case 'future': label = t.periods; IconComponent = Calendar; break;
                    case 'cashflow': label = t.cashFlow; IconComponent = BarChart3; break;
                    case 'paymentCalendar': label = paymentCalendarCopy.title; IconComponent = CalendarDays; break;
                    case 'cards': label = language === 'en' ? 'Cards' : 'Kartlar'; IconComponent = CreditCard; break;
                    case 'feedback': label = 'İstekler'; IconComponent = MessageSquare; break;
                    case 'reset': label = 'Sıfırla'; IconComponent = Trash2; colorClass = 'bg-red-50 dark:bg-red-900/20 text-red-500/80 dark:text-red-400'; borderColorClass = 'border-red-100 dark:border-red-900/30'; break;
                    case 'extract': label = t.statement; IconComponent = Receipt; break;
                    case 'portfolio': label = t.portfolio; IconComponent = Wallet; colorClass = 'bg-yellow-50 dark:bg-yellow-900/20 text-yellow-600 dark:text-yellow-400'; borderColorClass = 'border-yellow-100 dark:border-yellow-900/30'; break;
                    case 'settings': label = t.management; IconComponent = Settings; break;
                    default: return null;
                  }

                  return (
                    <button
                      key={itemId}
                      onClick={handleMenuClick}
                      className={`flex w-full min-w-0 flex-col items-center gap-2 rounded-xl py-2 group active:scale-95 focus-visible:ring-2 focus-visible:ring-indigo-500 transition-all duration-200 outline-none ${isShake ? 'animate-pulse' : ''} ${isSelected ? 'scale-110 z-10' : ''}`}
                    >
                      <div className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl shadow-sm border flex items-center justify-center transition-all relative overflow-hidden ${colorClass || 'bg-white dark:bg-slate-800 border-gray-100 dark:border-slate-700'} ${reorderMode ? 'ring-2 ring-indigo-500' : 'group-hover:-translate-y-1'}`}>
                        <IconComponent size={24} className={`transition-colors ${itemId === 'reset' ? 'text-red-500' : 'text-indigo-600 dark:text-indigo-400'}`} />
                      </div>
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 text-center leading-tight break-words max-w-full">{label}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}


          {showUpcomingPaymentsModal && (
            <div
              className="absolute inset-0 z-[90] flex items-center justify-center p-5 overscroll-none touch-none"
              onWheel={e => e.stopPropagation()}
              onTouchMove={e => {
                e.preventDefault()
                e.stopPropagation()
              }}
            >
              <div className="fixed inset-0 bg-gray-900/40 backdrop-blur-sm transition-all touch-none" onClick={() => setShowUpcomingPaymentsModal(false)}></div>
              <div className="bg-white dark:bg-slate-900 w-full max-w-[380px] max-h-[calc(100dvh-2.5rem)] rounded-[32px] sm:rounded-[36px] p-6 relative z-10 animate-scale-up shadow-2xl border border-white/50 dark:border-slate-800/50 overflow-hidden">
                <div className="flex items-center justify-between mb-5">
                  <div>
                    <h3 className="text-xl font-black text-gray-800 dark:text-white tracking-tight">{t.upcomingPayments}</h3>
                    <p className="text-xs text-gray-400 font-bold">{t.nextFiveDays}</p>
                  </div>
                  <button onClick={() => setShowUpcomingPaymentsModal(false)} className="w-10 h-10 rounded-full bg-gray-50 dark:bg-slate-800 flex items-center justify-center text-gray-400 hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors">x</button>
                </div>

                <div className="space-y-3 max-h-[55dvh] overflow-y-auto overscroll-contain touch-auto pr-1 custom-scrollbar">
                  {upcomingPayments.map(item => (
                    <div key={item.id} className="bg-amber-50/70 dark:bg-amber-900/20 rounded-2xl p-4 border border-amber-100 dark:border-amber-900/30 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 mb-1">
                          <p className="font-black text-gray-800 dark:text-white truncate">{item.description}</p>
                          <span className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-300 text-[9px] font-black uppercase">
                            {item.daysLeft === 0 ? t.today : item.daysLeft === 1 ? t.tomorrow : `${item.daysLeft} ${t.days.toLowerCase()}`}
                          </span>
                        </div>
                        <p className="text-[11px] font-bold text-gray-400">{item.user?.name || t.general} - {item.account?.name || t.noAccount}</p>
                      </div>
                      <p className="font-black text-amber-700 dark:text-amber-300 shrink-0">
                        {money(item.amount, { maximumFractionDigits: 0 })}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}


          <div className="mx-6 mb-4">
            <div className="flex items-center justify-between mb-2 px-1">
              <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider">{t.budgetManagement}</h3>
              <button
                type="button"
                onClick={() => setIsPersonOrderMode(active => !active)}
                className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all ${isPersonOrderMode ? 'bg-indigo-600 text-white shadow-sm' : 'bg-white dark:bg-slate-800 text-gray-400 border border-gray-100 dark:border-slate-700'}`}
              >
                {isPersonOrderMode ? t.done : t.edit}
              </button>
            </div>
            <div className="space-y-3 mb-4">
              {orderedDashboardUsers.map((user, userIndex) => {
                const userLimit = userLimits[user.id] || 0
                const { spent: userSpending, remaining } = getMonthlyBudget({
                  accounts: data.accounts || [],
                  transactions: data.transactions || [],
                  userId: user.id,
                  month: currentMonth,
                  limit: userLimit,
                })
                const percentage = userLimit > 0 ? Math.min(Math.max((userSpending / userLimit) * 100, 0), 100) : 0
                const isLimitExceeded = userLimit > 0 && userSpending > userLimit


                return (
                  <div
                    key={user.id}
                    onClick={() => {
                      if (isPersonOrderMode) return
                      setSelectedMonthDetail({ monthKey: currentMonth, selectedUserId: user.id })
                      setCurrentView('budgetDetail')
                    }}
                    className={`bg-white dark:bg-slate-800 p-3 sm:p-4 rounded-2xl shadow-sm border border-slate-200/80 dark:border-slate-700 relative overflow-hidden group transition-transform duration-300 ${isPersonOrderMode ? 'ring-2 ring-indigo-400/60' : 'hover:border-indigo-300 dark:hover:border-indigo-500 cursor-pointer'}`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className={`w-8 h-8 shrink-0 rounded-xl flex items-center justify-center font-bold text-base text-white  ${user.id === 'u1' ? 'bg-indigo-500' : 'bg-pink-500'}`}>
                          {user.symbol || user.name.charAt(0)}
                        </div>
                        <span className="font-bold text-gray-800 dark:text-white text-base transition-colors truncate">{user.name}</span>
                      </div>
                      {!isPersonOrderMode && <ArrowRight size={18} aria-hidden="true" className="shrink-0 text-slate-400" />}
                      {isPersonOrderMode && (
                        <div className="flex items-center gap-1 shrink-0" onClick={event => event.stopPropagation()}>
                          <button
                            type="button"
                            aria-label={`${user.name} yukarı taşı`}
                            disabled={userIndex === 0}
                            onClick={() => moveDashboardUser(user.id, -1)}
                            className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300 disabled:opacity-30 flex items-center justify-center active:scale-95"
                          >
                            <ChevronUp size={18} strokeWidth={3} />
                          </button>
                          <button
                            type="button"
                            aria-label={`${user.name} aşağı taşı`}
                            disabled={userIndex === orderedDashboardUsers.length - 1}
                            onClick={() => moveDashboardUser(user.id, 1)}
                            className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300 disabled:opacity-30 flex items-center justify-center active:scale-95"
                          >
                            <ChevronDown size={18} strokeWidth={3} />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 dark:bg-slate-900/60 px-2.5 py-1.5 mb-2.5">
                      <div>
                        <p className="text-slate-600 dark:text-slate-400 text-xs font-semibold">{t.spent}</p>
                        <p className={`text-lg sm:text-2xl font-bold tracking-tight tabular-nums break-words ${isLimitExceeded ? 'text-red-500' : 'text-gray-800 dark:text-white transition-colors'}`}>
                          {money(userSpending, { maximumFractionDigits: 0 })}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-slate-600 dark:text-slate-400 text-xs font-semibold">{t.remaining}</p>
                        <p className="text-lg sm:text-2xl font-bold tabular-nums tracking-tight break-words text-slate-700 dark:text-slate-200 transition-colors">
                          {userLimit > 0 ? money(remaining, { maximumFractionDigits: 0 }) : '—'}
                        </p>
                      </div>
                    </div>

                    {userLimit > 0 && (
                      <div>
                        <div role="progressbar" aria-label={t.spent} aria-valuenow={Math.round(percentage)} className="h-1.5 bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden mb-1">
                          <div
                            className={`h-full rounded-full transition-all duration-1000 ease-out ${isLimitExceeded ? 'bg-red-500' : 'bg-gradient-to-r from-indigo-500 to-purple-500'}`}
                            style={{ width: `${percentage}%` }}
                          ></div>
                        </div>

                        <div className="flex justify-between text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                          <span className="tabular-nums">{percentage.toFixed(0)}%</span>
                          <span>Limit: {money(userLimit, { maximumFractionDigits: 0 })}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )

              })}
            </div>
          </div>

          <div className="mx-6 mb-8">
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-2 px-1">{t.investment}</h3>
            <div
              onClick={handleOpenPortfolio}
              className="bg-white dark:bg-slate-800 p-5 rounded-[32px] shadow-[0_4px_20px_rgba(0,0,0,0.03)] border border-white dark:border-slate-700 relative overflow-hidden group hover:scale-[1.02] transition-transform duration-300 cursor-pointer"
            >
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-yellow-100 dark:bg-yellow-900/30 flex items-center justify-center text-yellow-600 dark:text-yellow-400 shadow-inner group-hover:bg-yellow-500 group-hover:text-white transition-all duration-300">
                    <Wallet size={20} />
                  </div>
                  <div>
                    <span className="font-bold text-gray-800 dark:text-white text-lg transition-colors">{t.portfolio}</span>
                    <p className="text-[10px] text-gray-400 font-medium italic mt-0.5">{t.portfolioSub}</p>
                  </div>
                </div>
                <div className="w-8 h-8 rounded-full flex items-center justify-center text-slate-300 group-hover:text-yellow-600 dark:group-hover:text-yellow-400 transition-colors">
                  <ArrowRight size={20} />
                </div>
              </div>

              <div className="flex justify-between items-end">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <p className="text-gray-400 text-xs font-bold uppercase tracking-wider">{t.totalAsset}</p>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsBalanceHidden(!isBalanceHidden);
                      }}
                      className="p-1 rounded-lg bg-gray-50 dark:bg-slate-800 text-gray-400 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors"
                    >
                      {isBalanceHidden ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                  <p className="text-3xl font-black tracking-tight text-gray-800 dark:text-white transition-colors">
                    {isBalanceHidden
                      ? '••••••'
                      : money(portfolio.lastTotal, { maximumFractionDigits: 0 })
                    }
                  </p>
                </div>
                <div className="text-right">
                  {lastUpdateTime && (
                    <div className="flex flex-col items-end">
                        <p className="text-[8px] text-gray-400 font-bold uppercase tracking-widest mb-0.5">{t.liveRate}</p>
                      <p className="text-[10px] text-yellow-600 dark:text-yellow-500 font-black">
                        {new Date(lastUpdateTime).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Decorative Background sparkle */}
              <div className="absolute -bottom-4 -right-4 w-24 h-24 bg-yellow-100/20 dark:bg-yellow-900/10 rounded-full blur-xl group-hover:scale-150 transition-transform duration-700"></div>
            </div>
          </div>


        </div>

        {/* Floating Add Spending Button Removed and Moved to Header */}
      </div>


      {showSubscriptionModal && renderSubscriptionModal()}

      {
        showAddModal && (
          <div className="absolute inset-0 z-[70] flex items-end sm:items-center justify-center pointer-events-none">
            <div className="fixed inset-0 bg-gray-900/40 backdrop-blur-md pointer-events-auto transition-opacity" onClick={() => { setShowAddModal(false); setTransactionStep(1); setAmount(''); setInstallmentAmountMode('total'); setEditingTransaction(null); }}></div>
            <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full sm:w-[420px] h-[92vh] md:h-[85vh] md:max-h-[850px] rounded-t-[40px] sm:rounded-[40px] p-6 sm:p-8 relative z-10 animate-slide-up shadow-2xl flex flex-col pointer-events-auto border border-white/50 dark:border-slate-800/50 transition-colors overflow-x-hidden">
              <div className="w-16 h-1.5 bg-gray-300/50 rounded-full mx-auto mb-8 sm:hidden"></div>
              <div className="flex justify-between items-center mb-6">
                <div>
                  <h3 className="text-2xl font-black text-gray-800 dark:text-white tracking-tight transition-colors">{editingTransaction ? t.editTransaction : t.newTransaction}</h3>
                  <p className="text-sm text-gray-500 font-medium">{transactionStep === 1 ? t.enterAmount : t.setDetails}</p>
                </div>
                <button onClick={() => { setShowAddModal(false); setTransactionStep(1); setAmount(''); setInstallmentAmountMode('total'); setEditingTransaction(null); }} className="w-10 h-10 rounded-full bg-gray-50 dark:bg-slate-800 flex items-center justify-center text-gray-400 font-bold text-xl hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors">✕</button>
              </div>

              <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0 overflow-hidden">
                <div className="flex-1 overflow-y-auto overflow-x-hidden custom-scrollbar pr-1">
                  {transactionStep === 1 ? (
                    <div className="flex-1 flex flex-col justify-center mb-6 py-12">
                      <div className="relative">
                        <span className="absolute left-6 top-1/2 -translate-y-1/2 text-gray-400 text-4xl font-light">{'\u20BA'}</span>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          className="w-full pl-14 pr-6 py-8 text-6xl font-black text-gray-800 dark:text-white bg-white dark:bg-slate-800 shadow-inner rounded-[40px] border border-gray-100 dark:border-slate-700 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 transition-all outline-none text-center placeholder-gray-200 dark:placeholder-slate-700"
                          placeholder="0"
                          value={amount}
                          onChange={e => setAmount(e.target.value)}
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              if (amount) {
                                e.target.blur();
                                setTransactionStep(2);
                              }
                            }
                          }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="animate-slide-up space-y-6">
                      <div className="flex flex-wrap items-center gap-2 mb-4" onClick={() => setTransactionStep(1)}>
                        <span className="text-3xl font-black text-indigo-600 dark:text-indigo-400">
                          {money(parseMoneyInput(amount) || 0)}
                        </span>
                        {isInstallment && (
                          <span className="text-[10px] bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300 px-2 py-1 rounded-lg font-black uppercase">
                            {installmentAmountMode === 'monthly' ? 'Taksit Tutarı' : 'Toplam Tutar'}
                          </span>
                        )}
                        <span className="text-xs bg-gray-100 dark:bg-slate-800 text-gray-500 dark:text-gray-400 px-2 py-1 rounded-lg font-bold cursor-pointer hover:bg-gray-200 dark:hover:bg-slate-700 transition-colors">Düzenle</span>
                      </div>

                      <div className="mb-6">
                        <label className="block text-xs font-bold text-gray-400 mb-2.5 uppercase tracking-wide pl-2">Tarih</label>
                        <div className="flex items-center gap-2">
                          <input
                            id="date-input-2"
                            type="date"
                            className="flex-1 p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all placeholder-gray-400 dark:placeholder-gray-500"
                            value={date}
                            onChange={e => setDate(e.target.value)}
                          />
                          <button type="button" onClick={() => document.getElementById('date-input-2').showPicker()} className="w-12 h-12 flex items-center justify-center bg-indigo-50 dark:bg-indigo-900/30 text-indigo-500 dark:text-indigo-400 rounded-2xl border border-indigo-100 dark:border-indigo-900/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 active:scale-95 transition-all shrink-0">
                            <Calendar size={20} />
                          </button>
                        </div>
                      </div>

                      <div className="bg-gray-100/50 dark:bg-slate-800 p-1.5 rounded-2xl flex flex-wrap gap-1 mb-6 border border-gray-100 dark:border-slate-700 transition-colors">
                        {authorizedUsers.map(u => (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => handleUserChange(u.id)}
                            className={`flex-1 py-3 rounded-xl text-sm font-bold transition-all duration-300 ${newUser === u.id
                              ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-sm scale-[1.02]'
                              : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'
                              }`}
                          >
                            {u.name}
                          </button>
                        ))}
                        {authorizedUsers.length === 0 && (
                          <div className="w-full py-4 px-4 bg-amber-50 dark:bg-amber-900/20 rounded-xl border border-amber-100 dark:border-amber-800/50 text-center">
                            <p className="text-[10px] font-black text-amber-600 dark:text-amber-400 uppercase tracking-wider mb-1">Yetkiniz Yok</p>
                            <p className="text-[11px] text-amber-500 dark:text-amber-500 leading-tight">Yönetim menüsünden kendi adınızı <b>"Bu Benim"</b> seçeneği ile eşleştirin.</p>
                          </div>
                        )}
                      </div>

                      <div className="space-y-6 mb-6">
                        <div>
                          <label className="block text-xs font-bold text-gray-400 mb-2.5 uppercase tracking-wide pl-2">Hesap</label>
                          <div className="relative">
                            <select
                              className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 appearance-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all cursor-pointer"
                              value={newAccount}
                              onChange={e => setNewAccount(e.target.value)}
                            >
                              {activeAccounts.filter(a => a.userId === newUser).map(acc => (
                                <option key={acc.id} value={acc.id}>{acc.name}</option>
                              ))}
                            </select>
                            <div className="absolute right-5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none text-xs">▼</div>
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-gray-400 mb-2.5 uppercase tracking-wide pl-2">Açıklama</label>
                          <input
                            type="text"
                            className="w-full p-4 bg-gray-50/50 dark:bg-slate-800 text-gray-800 dark:text-white font-bold rounded-2xl border border-gray-200 dark:border-slate-700 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition-all placeholder-gray-300 dark:placeholder-gray-600"
                            placeholder="Örn: Market alışverişi"
                            value={description}
                            onChange={e => { setDescription(e.target.value); if (!categoryTouched) setTransactionCategory(inferTransactionCategory(e.target.value)); }}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-gray-400 mb-2.5 uppercase tracking-wide pl-2">{language === 'en' ? 'Category' : 'Kategori'}</label>
                          <div className="flex gap-2 overflow-x-auto custom-scrollbar pb-1">
                            {expenseCategories.map(category => {
                              const isSelected = transactionCategory === category.id
                              return (
                                <button
                                  key={category.id}
                                  type="button"
                                  onClick={() => { setTransactionCategory(category.id); setCategoryTouched(true); }}
                                  className={`px-3 py-2 rounded-2xl text-xs font-black border whitespace-nowrap transition-all ${isSelected ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm' : 'bg-gray-50 dark:bg-slate-800 text-gray-500 dark:text-gray-300 border-gray-100 dark:border-slate-700'}`}
                                >
                                  {language === 'en' ? category.en : category.tr}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      </div>

                      <div className="mb-6">
                        <div
                          className={`flex items-center justify-between p-3.5 rounded-2xl border cursor-pointer transition-all duration-300 ${isInstallment ? 'bg-indigo-50 dark:bg-indigo-900/20 border-indigo-200 dark:border-indigo-800' : 'bg-gray-50 dark:bg-slate-800 border-gray-200 dark:border-slate-700 hover:bg-gray-100 dark:hover:bg-slate-700'}`}
                          onClick={() => setIsInstallment(!isInstallment)}
                        >
                          <div className="flex items-center gap-2.5">
                            <div className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors shrink-0 ${isInstallment ? 'bg-indigo-100 dark:bg-indigo-900 text-indigo-600 dark:text-indigo-400' : 'bg-gray-200 dark:bg-slate-700 text-gray-500 dark:text-gray-400'}`}>
                              <Calendar size={16} />
                            </div>
                            <span className={`text-sm font-bold whitespace-nowrap ${isInstallment ? 'text-indigo-900 dark:text-indigo-300' : 'text-gray-600 dark:text-gray-400'}`}>Taksitlendir</span>
                          </div>
                          <div className={`w-12 h-7 rounded-full p-0.5 transition-colors duration-300 shrink-0 ${isInstallment ? 'bg-indigo-600' : 'bg-gray-300'}`}>
                            <div className={`bg-white w-6 h-6 rounded-full shadow-sm transform transition-transform duration-300 ${isInstallment ? 'translate-x-5' : 'translate-x-0'}`}></div>
                          </div>
                        </div>

                        {isInstallment && (
                          <div className="mt-6 animate-slide-up">
                            <div className="bg-gray-100/50 dark:bg-slate-800/70 p-1.5 rounded-2xl flex gap-1 mb-4 border border-gray-100 dark:border-slate-700">
                              {[
                                { key: 'total', label: 'Toplam Tutar' },
                                { key: 'monthly', label: 'Taksit Tutarı' }
                              ].map(option => (
                                <button
                                  key={option.key}
                                  type="button"
                                  onClick={() => setInstallmentAmountMode(option.key)}
                                  className={`flex-1 py-3 px-2 rounded-xl text-xs font-black transition-all ${installmentAmountMode === option.key
                                    ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-400 shadow-sm'
                                    : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'
                                    }`}
                                >
                                  {option.label}
                                </button>
                              ))}
                            </div>

                            <div className="grid grid-cols-5 gap-1.5 sm:gap-2 mb-4">
                              {[2, 3, 6, 9, 12].map(count => (
                                <button
                                  key={count}
                                  type="button"
                                  onClick={() => setInstallmentCount(count)}
                                  className={`py-3 px-1.5 rounded-2xl transition-all duration-300 flex items-center justify-center gap-1 border-2 ${installmentCount === count
                                    ? 'border-indigo-600 bg-indigo-600 text-white shadow-lg shadow-indigo-200 dark:shadow-indigo-900/40 scale-105 z-10'
                                    : 'border-gray-100 dark:border-slate-800 bg-gray-50/30 dark:bg-slate-800/30 text-gray-500 dark:text-gray-400 hover:border-gray-200 dark:hover:border-slate-700'
                                    }`}
                                >
                                  <span className="text-base font-black tracking-tight">{count}</span>
                                  <span className="text-[10px] font-bold opacity-80 mt-0.5">ay</span>
                                </button>
                              ))}
                            </div>

                            <div className="flex items-center justify-center gap-3 mb-6">
                              <div className="h-px bg-gray-100 dark:bg-slate-800 flex-1"></div>
                              <div className="relative w-32">
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  placeholder="Diğer Seçim"
                                  value={![2, 3, 6, 9, 12].includes(installmentCount) && installmentCount > 0 ? installmentCount : ''}
                                  onChange={(e) => setInstallmentCount(parseInt(e.target.value) || 0)}
                                  className={`w-full py-2 px-3 rounded-xl text-center text-sm font-black border-2 outline-none transition-all placeholder:text-[10px] placeholder:font-bold ${![2, 3, 6, 9, 12].includes(installmentCount) && installmentCount > 0
                                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400 shadow-sm pr-7'
                                    : 'border-gray-100 dark:border-slate-800 bg-transparent text-gray-400 focus:border-indigo-300'
                                    }`}
                                />
                                {![2, 3, 6, 9, 12].includes(installmentCount) && installmentCount > 0 && (
                                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-indigo-400 pointer-events-none animate-fade-in">ay</span>
                                )}
                              </div>
                              <div className="h-px bg-gray-100 dark:bg-slate-800 flex-1"></div>
                            </div>

                            {amount && !isNaN(parseMoneyInput(amount)) && installmentCount > 0 && (
                              <div className="bg-white/50 dark:bg-slate-800/50 p-6 rounded-2xl border border-gray-100 dark:border-slate-700 shadow-sm backdrop-blur-sm">
                                <div className="space-y-4">
                                  <div className="flex justify-between items-baseline">
                                    <span className="text-gray-500 dark:text-gray-400 text-sm font-medium">Aylık Ödeme</span>
                                    <div className="text-right">
                                      <span className="text-2xl font-black text-gray-900 dark:text-white tracking-tighter">
                                        {money(installmentAmountMode === 'monthly' ? parseMoneyInput(amount) : parseMoneyInput(amount) / installmentCount)}
                                      </span>
                                    </div>
                                  </div>
                                  <div className="h-px bg-gray-100 dark:bg-slate-700 w-full"></div>
                                  <div className="flex justify-between items-center">
                                    <span className="text-gray-400 dark:text-gray-500 text-xs font-medium">Toplam Tutar</span>
                                    <span className="text-gray-600 dark:text-gray-400 font-bold text-sm">
                                      {money(installmentAmountMode === 'monthly' ? parseMoneyInput(amount) * installmentCount : parseMoneyInput(amount))}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
                <div className="pt-6 border-t border-gray-100 dark:border-slate-800 mt-auto">
                  {transactionStep === 1 ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        if (amount) {
                          document.activeElement?.blur();
                          setTransactionStep(2);
                        }
                      }}
                      className={`w-full py-5 rounded-2xl font-bold text-lg shadow-xl transition-all flex items-center justify-center gap-2 group ${amount ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 shadow-gray-200 dark:shadow-slate-700 hover:bg-black dark:hover:bg-gray-200 active:scale-[0.98]' : 'bg-gray-100 dark:bg-slate-800 text-gray-400 cursor-not-allowed'}`}
                      disabled={!amount}
                    >
                      <span>Devam Et</span>
                      <ArrowRight size={18} className="group-hover:translate-x-1 transition-transform" />
                    </button>
                  ) : (
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => setTransactionStep(1)}
                        className="bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-gray-300 px-6 rounded-2xl font-bold text-lg hover:bg-gray-200 dark:hover:bg-slate-700 transition-colors"
                      >
                        <ArrowLeft size={18} />
                      </button>
                      <button
                        type="submit"
                        className="flex-1 bg-gray-900 dark:bg-white text-white dark:text-gray-900 py-5 rounded-2xl font-bold text-lg shadow-xl shadow-gray-200 dark:shadow-slate-800 active:scale-[0.98] transition-all hover:bg-black dark:hover:bg-gray-200 flex items-center justify-center gap-2 group"
                      >
                        <span>Kaydet</span>
                        <ArrowRight size={18} className="group-hover:translate-x-1 transition-transform" />
                      </button>
                    </div>
                  )}
                </div>
              </form>
            </div>
          </div >
        )
      }



      {
        selectedUserSummary && (
          <div className="absolute inset-0 z-[60] flex items-end sm:items-center justify-center pointer-events-none">
            <div className="fixed inset-0 bg-gray-900/40 backdrop-blur-md pointer-events-auto transition-opacity" onClick={() => setSelectedUserSummary(null)}></div>
            <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full sm:w-[420px] h-auto rounded-t-[40px] sm:rounded-[40px] p-8 relative z-10 animate-slide-up shadow-2xl flex flex-col pointer-events-auto border border-white/50 dark:border-slate-800/50 transition-colors">
              <div className="w-16 h-1.5 bg-gray-300/50 rounded-full mx-auto mb-8 sm:hidden"></div>

              <div className="flex justify-between items-center mb-8">
                <div>
                  <h3 className="text-2xl font-black text-gray-800 dark:text-white tracking-tight transition-colors">
                    {data.users.find(u => u.id === selectedUserSummary)?.name}
                  </h3>
                  <p className="text-sm text-gray-500 font-medium">Harcama Dağılımı</p>
                </div>
                <button onClick={() => setSelectedUserSummary(null)} className="w-10 h-10 rounded-full bg-gray-50 dark:bg-slate-800 flex items-center justify-center text-gray-400 font-bold text-xl hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors">✕</button>
              </div>

              <div className="space-y-4">
                {activeAccounts
                  .filter(acc => acc.userId === selectedUserSummary)
                  .map(acc => {
                    const accountDebt = activeTransactions
                      .filter(t => t.accountId === acc.id)
                      .filter(isExpenseTransaction)
                      .reduce((acc, curr) => acc + curr.amount, 0)

                    if (accountDebt === 0) return null

                    return (
                      <div key={acc.id} className="bg-white dark:bg-slate-800 p-5 rounded-3xl shadow-[0_4px_20px_rgba(0,0,0,0.03)] border border-gray-100 dark:border-slate-700 flex justify-between items-center hover:scale-[1.02] transition-transform">
                        <div className="flex items-center gap-4">
                          <div className="w-12 h-12 bg-indigo-50 dark:bg-indigo-900/30 rounded-2xl flex items-center justify-center text-indigo-500 dark:text-indigo-400 text-xl shadow-inner transition-colors">
                            <CreditCard size={20} />
                          </div>
                          <div>
                            <p className="font-bold text-gray-800 dark:text-white text-sm transition-colors">{acc.name}</p>
                            <p className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">Toplam</p>
                          </div>
                        </div>
                        <p className="font-black text-gray-900 dark:text-white text-lg tracking-tight transition-colors">
                          {money(accountDebt)}
                        </p>
                      </div>
                    )
                  })
                }
                {
                  activeAccounts
                    .filter(acc => acc.userId === selectedUserSummary)
                    .every(acc => activeTransactions.filter(t => t.accountId === acc.id).filter(isExpenseTransaction).reduce((a, c) => a + c.amount, 0) === 0) && (
                    <div className="text-center py-10 text-gray-400">
                      <p className="text-sm">Bu kullanıcı için aktif borç bulunamadı.</p>
                    </div>
                  )
                }
              </div>
            </div>
          </div>
        )
      }


      {
        showLimitModal && (
          <div className="absolute inset-0 z-[60] flex items-center justify-center p-4">
            <div className="fixed inset-0 bg-gray-900/40 backdrop-blur-sm transition-all" onClick={() => setShowLimitModal(false)}></div>
            <div className="bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl w-full max-w-[320px] rounded-[40px] p-8 relative z-10 animate-scale-up text-center shadow-[0_20px_50px_rgba(0,0,0,0.1)] border border-white/50 dark:border-slate-800/50">
              <h3 className="text-xl font-black text-gray-800 dark:text-white mb-8 tracking-tight transition-colors">Limit Ayarları</h3>

              <div className="bg-gray-100/50 dark:bg-slate-800/50 p-1.5 rounded-2xl flex mb-8 backdrop-blur-md transition-colors">
                {activeUsers.map(u => (
                  <button
                    key={u.id}
                    onClick={() => setLimitModalUser(u.id)}
                    className={`flex-1 py-2.5 rounded-xl text-xs font-bold transition-all duration-300 ${limitModalUser === u.id ? 'bg-white dark:bg-slate-700 shadow-sm text-indigo-600 dark:text-indigo-400 scale-[1.02]' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'}`}
                  >
                    {u.name}
                  </button>
                ))}
              </div>

              <div className="mb-10 relative">
                <p className="text-xs text-gray-400 font-bold uppercase tracking-widest mb-2">Aylık Harcama Limiti</p>
                <div className="flex items-center justify-center gap-1">
                  <span className="text-xl font-black text-indigo-600 dark:text-indigo-500 mt-1">{'\u20BA'}</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={limitModalUser ? userLimits[limitModalUser] : 0}
                    onChange={(e) => setUserLimits(prev => ({ ...prev, [limitModalUser]: Number(e.target.value) }))}
                    className="w-48 text-5xl font-black text-indigo-600 dark:text-indigo-500 bg-transparent border-none outline-none text-center tracking-tighter transition-all focus:scale-105 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    placeholder="0"
                  />
                </div>
              </div>

              <div className="relative mb-10 px-2">
                <input
                  type="range"
                  min="0"
                  max="100000"
                  step="1000"
                  className="w-full h-3 bg-gray-200 rounded-full appearance-none cursor-pointer accent-indigo-600 hover:accent-indigo-500 transition-all"
                  value={limitModalUser ? userLimits[limitModalUser] : 0}
                  onChange={(e) => setUserLimits(prev => ({ ...prev, [limitModalUser]: Number(e.target.value) }))}
                />
                <div className="flex justify-between text-[10px] text-gray-400 font-bold mt-3 uppercase tracking-wider">
                  <span>0</span>
                  <span>Limit</span>
                  <span>100k</span>
                </div>
              </div>

              <button
                onClick={() => {
                  setShowLimitModal(false)
                  setLimitModalUser(null)
                  setSuccessMessage('Limit ayarları başarıyla kaydedildi.')
                  setShowSuccessModal(true)
                }}
                className="w-full bg-gray-900 dark:bg-white text-white dark:text-gray-900 py-4 rounded-2xl font-bold text-lg shadow-lg active:scale-[0.98] transition-all hover:bg-black dark:hover:bg-gray-100"
              >
                Kaydet
              </button>
            </div>
          </div>
        )
      }

      {
        showUserModal && (
          <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center pointer-events-none">
            <div className="fixed inset-0 bg-gray-900/40 backdrop-blur-md pointer-events-auto transition-opacity" onClick={() => setShowUserModal(false)}></div>
            <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full sm:w-[420px] h-[90dvh] max-h-[800px] rounded-t-[40px] sm:rounded-[40px] p-6 sm:p-8 relative z-10 animate-slide-up shadow-2xl flex flex-col pointer-events-auto border border-white/50 dark:border-slate-800/50 transition-colors">
              <div className="w-16 h-1.5 bg-gray-300/50 rounded-full mx-auto mb-8 sm:hidden"></div>

              <div className="flex justify-between items-center mb-8">
                <div>
                  <h3 className="text-2xl font-black text-gray-800 dark:text-white tracking-tight transition-colors">Kişi Yönetimi</h3>
                  <p className="text-sm text-gray-500 font-medium">Kullanıcıları düzenleyin</p>
                </div>
                <button onClick={() => setShowUserModal(false)} className="w-10 h-10 rounded-full bg-gray-50 dark:bg-slate-800 flex items-center justify-center text-gray-400 font-bold text-xl hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors">✕</button>
              </div>

              <div className="flex-1 overflow-y-auto custom-scrollbar mb-8 pr-2">
                <div className="space-y-4">
                  {activeUsers.map(user => (
                    <div key={user.id} className="bg-white dark:bg-slate-800 p-5 rounded-3xl shadow-[0_4px_20px_rgba(0,0,0,0.03)] border border-gray-100 dark:border-slate-700 flex justify-between items-center group hover:scale-[1.01] transition-all">
                      <div className="flex items-center gap-4">
                        <button
                          onClick={() => {
                            setSelectedUserForSymbol(user.id);
                            setShowSymbolPicker(true);
                          }}
                          className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-inner transition-transform active:scale-95 group/avatar relative overflow-hidden ${user.id === 'u1' ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-500 shadow-indigo-100/50' : 'bg-pink-50 dark:bg-pink-900/30 text-pink-500 shadow-pink-100/50'}`}
                        >
                          <span className="text-2xl z-10">{user.symbol || user.name.charAt(0)}</span>
                          <div className="absolute inset-0 bg-black/0 group-hover/avatar:bg-black/5 flex items-center justify-center transition-colors">
                            <Plus size={10} className="opacity-0 group-hover/avatar:opacity-100 text-gray-400 mt-8" />
                          </div>
                        </button>
                        <div>
                          <p className="font-bold text-gray-800 dark:text-white text-base transition-colors">{user.name}</p>
                          <p className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">Kullanıcı</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {!user.profileId && (
                          <button
                            onClick={() => handleClaimAccount(user.id)}
                            className="px-3 py-1.5 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 text-[10px] font-black uppercase rounded-lg border border-indigo-100 dark:border-indigo-800/50 hover:bg-indigo-100 transition-all active:scale-95"
                          >
                            Bu Benim
                          </button>
                        )}
                        {user.profileId === profile?.id && (
                          <button
                            onClick={() => handleUnclaimAccount(user.id)}
                            className="px-2 py-1 bg-green-50 dark:bg-green-900/30 text-green-600 dark:text-green-400 text-[10px] font-black uppercase rounded-lg border border-green-100 dark:border-green-800/50 hover:bg-green-100 transition-all active:scale-95"
                            title="Eşleşmeyi Kaldır"
                          >
                            Siz
                          </button>
                        )}
                        <button
                          onClick={() => handleDeleteUser(user.id)}
                          className="w-10 h-10 flex items-center justify-center rounded-2xl bg-red-50 dark:bg-red-900/20 text-red-500 opacity-60 hover:opacity-100 hover:bg-red-100 dark:hover:bg-red-900/40 transition-all"
                          title="Kişiyi Sil"
                        >
                          <Trash2 size={16} strokeWidth={2} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-gray-50/80 dark:bg-slate-800/80 backdrop-blur-sm rounded-[32px] p-6 border border-gray-100 dark:border-slate-700 transition-colors">
                <h4 className="font-bold text-gray-800 dark:text-white text-sm mb-4 flex items-center gap-2 transition-colors">
                  <span className="w-6 h-6 bg-teal-100 dark:bg-teal-900/30 rounded-full flex items-center justify-center text-xs text-teal-600 dark:text-teal-400"><Plus size={14} /></span>
                  Yeni Kişi Ekle
                </h4>
                <div className="flex gap-3">
                  <input
                    type="text"
                    placeholder="İsim Girin"
                    className="flex-1 p-4 bg-white dark:bg-slate-900 rounded-2xl text-sm font-bold outline-none border border-transparent focus:ring-2 focus:ring-teal-100 dark:focus:ring-teal-900 transition-all placeholder-gray-300 dark:placeholder-gray-600 text-gray-800 dark:text-white"
                    value={newUserName}
                    onChange={e => setNewUserName(e.target.value)}
                  />
                  <button
                    onClick={handleAddUser}
                    className="bg-gray-900 dark:bg-white text-white dark:text-gray-900 w-14 rounded-2xl flex items-center justify-center font-bold text-2xl shadow-lg hover:scale-105 active:scale-95 transition-all"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            {/* Symbol Picker Overlay */}
            {showSymbolPicker && (
              <div className="absolute inset-0 z-[70] flex items-center justify-center p-6 sm:p-12 pointer-events-auto">
                <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm transition-all animate-fade-in" onClick={() => setShowSymbolPicker(false)}></div>
                <div className="bg-white/98 dark:bg-slate-900/98 backdrop-blur-2xl w-full max-w-[320px] rounded-[40px] p-8 relative z-[80] animate-scale-up shadow-3xl border border-white/50 dark:border-slate-800/50">
                  <div className="flex justify-between items-center mb-6">
                    <h4 className="text-lg font-black text-gray-800 dark:text-white tracking-tight transition-colors">Sembol Seç</h4>
                    <button onClick={() => setShowSymbolPicker(false)} className="text-gray-400 hover:text-gray-600 font-bold transition-colors">✕</button>
                  </div>
                  <div className="grid grid-cols-4 gap-4 max-h-[300px] overflow-y-auto custom-scrollbar pr-2 pb-2">
                    {availableSymbols.map(sym => (
                      <button
                        key={sym}
                        onClick={() => handleUpdateUserSymbol(selectedUserForSymbol, sym)}
                        className="w-12 h-12 rounded-2xl bg-gray-50 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 flex items-center justify-center text-2xl transition-all hover:scale-110 active:scale-90 border border-transparent hover:border-indigo-100 dark:hover:border-indigo-800"
                      >
                        {sym}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )
      }


      {
        showCardsModal && (
          <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center pointer-events-none">
            <div className="fixed inset-0 bg-gray-900/40 backdrop-blur-md pointer-events-auto transition-opacity" onClick={() => setShowCardsModal(false)}></div>
            <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full sm:w-[420px] h-[90dvh] max-h-[800px] rounded-t-[40px] sm:rounded-[40px] p-6 sm:p-8 relative z-10 animate-slide-up shadow-2xl flex flex-col pointer-events-auto border border-white/50 dark:border-slate-800/50 transition-colors">
              <div className="w-16 h-1.5 bg-gray-300/50 rounded-full mx-auto mb-8 sm:hidden"></div>

              <div className="flex justify-between items-center mb-8">
                <div>
                  <h3 className="text-2xl font-black text-gray-800 dark:text-white tracking-tight transition-colors">Kart Yönetimi</h3>
                  <p className="text-sm text-gray-500 font-medium">Kayıtlı kartlarınızı düzenleyin</p>
                </div>
                <button onClick={() => setShowCardsModal(false)} className="w-10 h-10 rounded-full bg-gray-50 dark:bg-slate-800 flex items-center justify-center text-gray-400 font-bold text-xl hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors">✕</button>
              </div>

              <div className="flex-1 overflow-y-auto custom-scrollbar mb-8 pr-2">
                <div className="space-y-4">
                  {activeAccounts.map(acc => {
                    const user = activeUsers.find(u => u.id === acc.userId)
                    return (
                      <div key={acc.id} className="bg-white dark:bg-slate-800 p-5 rounded-3xl shadow-[0_4px_20px_rgba(0,0,0,0.03)] border border-gray-100 dark:border-slate-700 flex justify-between items-center group hover:scale-[1.01] transition-all">
                        <div className="flex items-center gap-4">
                          <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-inner transition-colors ${user?.id === 'u1' ? 'bg-indigo-50 text-indigo-500' : 'bg-pink-50 text-pink-500'}`}>
                            <CreditCard size={20} strokeWidth={2} />
                          </div>
                          <div>
                            <p className="font-bold text-gray-800 dark:text-white text-base transition-colors">{acc.name}</p>
                            <p className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">{user?.name}</p>
                          </div>
                        </div>
                        <button
                          onClick={() => handleDeleteCard(acc.id)}
                          className="w-10 h-10 flex items-center justify-center rounded-2xl bg-red-50 dark:bg-red-900/20 text-red-500 opacity-60 hover:opacity-100 hover:bg-red-100 dark:hover:bg-red-900/40 transition-all"
                          title="Kartı Sil"
                        >
                          <Trash2 size={16} strokeWidth={2} />
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className="bg-gray-50/80 dark:bg-slate-800/80 backdrop-blur-sm rounded-[32px] p-6 border border-gray-100 dark:border-slate-700 transition-colors">
                <h4 className="font-bold text-gray-800 dark:text-white text-sm mb-4 flex items-center gap-2 transition-colors">
                  <span className="w-6 h-6 bg-indigo-100 dark:bg-indigo-900/30 rounded-full flex items-center justify-center text-xs text-indigo-600 dark:text-indigo-400"><Plus size={14} /></span>
                  Yeni Kart Ekle
                </h4>
                <div className="flex gap-2 mb-4">
                  {activeUsers.map(u => (
                    <button
                      key={u.id}
                      onClick={() => setNewCardUser(u.id)}
                      className={`flex-1 py-3 rounded-2xl text-xs font-bold transition-all border border-transparent ${newCardUser === u.id ? 'bg-white dark:bg-slate-900 shadow-md text-indigo-600 dark:text-indigo-400 border-gray-50 dark:border-slate-800' : 'bg-gray-100 dark:bg-slate-900/50 text-gray-400 hover:bg-gray-200 dark:hover:bg-slate-900'}`}
                    >
                      {u.name}
                    </button>
                  ))}
                </div>
                <div className="flex gap-3">
                  <input
                    type="text"
                    placeholder="Kart Adı (Örn: Bonus)"
                    className="flex-1 p-4 bg-white dark:bg-slate-900 rounded-2xl text-sm font-bold outline-none border border-transparent focus:ring-2 focus:ring-indigo-100 dark:focus:ring-indigo-900 transition-all placeholder-gray-300 dark:placeholder-gray-600 text-gray-800 dark:text-white"
                    value={newCardName}
                    onChange={e => setNewCardName(e.target.value)}
                  />
                  <button
                    onClick={handleAddCard}
                    className="bg-gray-900 dark:bg-white text-white dark:text-gray-900 w-14 rounded-2xl flex items-center justify-center font-bold text-2xl shadow-lg hover:scale-105 active:scale-95 transition-all"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>
          </div>
        )
      }


      {/* Extract Modal */}
      {
        showExtractModal && (
          <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center pointer-events-none">
            <div className="fixed inset-0 bg-gray-900/40 backdrop-blur-md pointer-events-auto transition-opacity" onClick={() => setShowExtractModal(false)}></div>
            <div id="print-area" role="dialog" aria-modal="true" aria-labelledby="statement-title" className="statement-sheet bg-slate-50 dark:bg-slate-900 w-full sm:max-w-2xl rounded-t-3xl sm:rounded-3xl relative z-10 shadow-2xl overflow-y-auto custom-scrollbar pointer-events-auto">
              <div className="w-10 h-1 bg-gray-300 rounded-full mx-auto mb-3 sm:hidden no-print"></div>

              {/* Print Only Header */}
              <div className="print-header hidden mb-10 border-b-2 border-indigo-900 pb-6">
                <div className="flex justify-between items-center">
                  <div>
                    <h1 className="text-3xl font-black text-indigo-900">AIEkonomi</h1>
                    <p className="text-gray-500 font-bold uppercase tracking-widest text-xs">Finansal İşlem Ekstresi</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-gray-800">{dateLabel(new Date(), { day: '2-digit', month: 'long', year: 'numeric' })}</p>
                    <p className="text-xs text-gray-500 capitalize">{dateLabel(extractMonth + '-01', { month: 'long', year: 'numeric' })} Dönemi</p>
                  </div>
                </div>
              </div>

              <div className="statement-toolbar flex justify-between items-center gap-2 mb-4 border-b border-slate-200 dark:border-slate-700 no-print">
                <div>
                  <h3 id="statement-title" className="text-2xl font-black text-gray-800 dark:text-white tracking-tight transition-colors">{language === 'en' ? 'Statement' : 'Ekstre'}</h3>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleShareWhatsApp}
                    className="w-10 h-10 rounded-full bg-green-50 dark:bg-green-900/30 flex items-center justify-center text-green-600 dark:text-green-400 hover:bg-green-100 dark:hover:bg-green-900/50 transition-colors"
                    title="WhatsApp ile Paylaş"
                  >
                    <Share2 size={18} />
                  </button>
                  <button
                    onClick={() => window.print()}
                    className="w-10 h-10 rounded-full bg-blue-50 dark:bg-blue-900/30 flex items-center justify-center text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                    title="Yazdır"
                  >
                    <Printer size={18} />
                  </button>
                  <button aria-label={language === 'en' ? 'Close' : 'Kapat'} onClick={() => setShowExtractModal(false)} className="w-10 h-10 rounded-full bg-gray-50 dark:bg-slate-800 flex items-center justify-center text-gray-400 font-bold text-xl hover:bg-gray-100 dark:hover:bg-slate-700 transition-colors">✕</button>
                </div>
              </div>

              <div className="bg-gray-100/50 dark:bg-slate-800/50 p-4 rounded-2xl mb-4 backdrop-blur-md transition-colors no-print">
                <label className="block text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">
                  {language === 'en' ? 'Statement Period' : 'Ekstre Dönemi'}
                </label>
                <select
                  value={extractMonth}
                  onChange={(event) => setExtractMonth(event.target.value)}
                  className="w-full bg-white dark:bg-slate-900 text-gray-800 dark:text-white rounded-xl px-4 py-3 text-sm font-black outline-none border border-gray-100 dark:border-slate-700"
                >
                  {extractMonthOptions.map(monthKey => (
                    <option key={monthKey} value={monthKey}>
                      {dateLabel(monthKey + '-01', { month: 'long', year: 'numeric' })}
                    </option>
                  ))}
                </select>
              </div>

              {/* Filter by User */}
              <div className="bg-gray-100/50 dark:bg-slate-800/50 p-1.5 rounded-2xl statement-filters mb-5 backdrop-blur-md transition-colors no-print">
                <button
                  onClick={() => setExtractFilterUser(null)}
                  className={`flex-1 py-3 px-4 rounded-xl text-xs font-bold transition-all duration-300 ${extractFilterUser === null ? 'bg-white dark:bg-slate-700 shadow-sm text-indigo-600 dark:text-indigo-400' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'}`}
                >
                  <div className="flex flex-col items-center">
                    <span>Tümü</span>
                    <span className={`text-[10px] mt-0.5 ${extractFilterUser === null ? 'text-indigo-500' : 'text-gray-400'}`}>
                      {money(
                        activeTransactions
                          .filter(t => t.status === 1 && t.date.startsWith(extractMonth))
                          .filter(isExpenseTransaction)
                          .reduce((acc, curr) => acc + curr.amount, 0)
                      )}
                    </span>
                  </div>
                </button>
                {activeUsers.map(u => {
                  const userAccs = reportAccounts.filter(a => a.userId === u.id).map(a => a.id);
                  const userTotal = activeTransactions
                    .filter(t => t.status === 1 && t.date.startsWith(extractMonth) && userAccs.includes(t.accountId))
                    .filter(isExpenseTransaction)
                    .reduce((acc, curr) => acc + curr.amount, 0);

                  return (
                    <button
                      key={u.id}
                      onClick={() => setExtractFilterUser(u.id)}
                      className={`flex-1 py-3 px-4 rounded-xl text-xs font-bold transition-all duration-300 ${extractFilterUser === u.id ? 'bg-white dark:bg-slate-700 shadow-sm text-indigo-600 dark:text-indigo-400' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'}`}
                    >
                      <div className="flex flex-col items-center">
                        <span>{u.name}</span>
                        <span className={`text-[10px] mt-0.5 ${extractFilterUser === u.id ? 'text-indigo-500' : 'text-gray-400'}`}>
                          {money(userTotal, { compact: true })}
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>

              <div className="space-y-3">
                <details className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800">
                  <summary className="cursor-pointer font-bold text-gray-800 dark:text-white">
                    {language === 'en' ? 'One-off expenses' : 'Tek seferlik harcamalar'}
                    <span className="float-right text-indigo-600 dark:text-indigo-400">{money(oneOffTotal)}</span>
                    <small className="block font-normal text-gray-500 dark:text-gray-400">
                      {oneOffExpenses.length} {language === 'en' ? 'transactions' : 'işlem'}
                    </small>
                  </summary>
                  {oneOffExpenses.length === 0 && <p className="mt-3 text-sm">{language === 'en' ? 'No one-off expenses this month.' : 'Bu ay tek seferlik harcama yok.'}</p>}
                  {oneOffExpenses.map(item => (
                    <div key={item.id} className="flex items-center justify-between gap-3 border-t border-gray-100 py-2 text-sm dark:border-slate-700 dark:text-gray-200">
                      <div>{getDisplayDescription(item.description) || (language === 'en' ? 'Expense' : 'Harcama')}
                        <small className="block text-gray-500">{dateLabel(item.date, { day: 'numeric', month: 'long' })}{renderStatementOwner(item.accountId)}</small>
                      </div>
                      <strong>{money(item.amount)}</strong>
                    </div>
                  ))}
                </details>
                <details className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800">
                  <summary className="cursor-pointer font-bold text-gray-800 dark:text-white">
                    {language === 'en' ? 'Installments this month' : 'Bu ayın taksitleri'}
                    <span className="float-right text-indigo-600 dark:text-indigo-400">{money(installmentTotal)}</span>
                  </summary>
                  {monthInstallments.length === 0 && <p className="mt-3 text-sm text-gray-500">{language === 'en' ? 'No installments this month.' : 'Bu aya ait alışveriş taksiti yok.'}</p>}
                  {monthInstallments.map(item => {
                    const description = getDisplayDescription(item.description)
                    const sequence = description.match(installmentSuffix)
                    return (
                      <div key={item.id} className="mt-2 border-t border-gray-100 pt-2 text-sm dark:border-slate-700 dark:text-gray-200">
                        <div className="flex justify-between gap-3">
                          <span>{description.replace(installmentSuffix, '') || (language === 'en' ? 'Purchase' : 'Alışveriş')}{renderStatementOwner(item.accountId)}</span>
                          <strong>{money(item.amount)}</strong>
                        </div>
                        {sequence && <small className="block text-gray-500 dark:text-gray-400">
                          {sequence[1]}/{sequence[2]} {language === 'en' ? 'installment' : 'taksit'} · {language === 'en' ? 'Purchase total' : 'Alışveriş toplamı'} {money(item.amount * Number(sequence[2]))}
                        </small>}
                      </div>
                    )
                  })}
                </details>
                <div className="bg-white dark:bg-slate-800 rounded-2xl p-3 sm:p-5 border border-gray-100 dark:border-slate-700 shadow-sm mb-5">
                  <div className="flex items-start justify-between gap-3 mb-5">
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Aylık Rapor</p>
                    <h4 className="text-lg font-black text-gray-800 dark:text-white capitalize">
                      {dateLabel(extractMonth + '-01', { month: 'long', year: 'numeric' })}
                    </h4>
                  </div>
                  <span className={`px-3 py-1.5 rounded-2xl text-[10px] font-black ${monthlyReport.net >= 0 ? 'bg-green-50 dark:bg-green-900/20 text-green-700 dark:text-green-300' : 'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-300'}`}>
                    {monthlyReport.net >= 0 ? 'Artı' : 'Açık'}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5 sm:gap-2 mb-5">
                  <div className="bg-green-50 dark:bg-green-900/20 rounded-xl p-2 sm:p-3 border border-green-100 dark:border-green-900/30">
                    <p className="text-[9px] font-black uppercase tracking-widest text-green-500 mb-1">Gelir</p>
                    <p className="text-sm font-black text-green-700 dark:text-green-300">{money(monthlyReport.income, { compact: true })}</p>
                  </div>
                  <div className="bg-red-50 dark:bg-red-900/20 rounded-xl p-2 sm:p-3 border border-red-100 dark:border-red-900/30">
                    <p className="text-[9px] font-black uppercase tracking-widest text-red-400 mb-1">Gider</p>
                    <p className="text-sm font-black text-red-600 dark:text-red-300">{money(monthlyReport.expenses, { compact: true })}</p>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-900 rounded-xl p-2 sm:p-3 border border-slate-100 dark:border-slate-700">
                    <p className="text-[9px] font-black uppercase tracking-widest text-gray-400 mb-1">Net</p>
                    <p className={`text-sm font-black ${monthlyReport.net >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-500 dark:text-red-400'}`}>{money(monthlyReport.net, { compact: true })}</p>
                  </div>
                </div>

                {activeUsers.length > 0 && (
                  <CashAdjustment key={[profile?.family_id, extractMonth, extractFilterUser].join(':')}
                    users={activeUsers} filter={extractFilterUser} report={monthlyReport}
                    onShowDetails={owner => {
                      setShowExtractModal(false)
                      setSelectedMonthDetail({ monthKey: extractMonth, selectedUserId: owner })
                      setCurrentView('budgetDetail')
                    }}
                    money={money} onSave={saveCash} english={language === 'en'} />
                )}
                <div className="space-y-4">
                  {monthlyReport.userBreakdown.length > 0 && (
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Kişi Dağılımı</p>
                        <p className="text-[10px] font-bold text-gray-400">{money(monthlyReport.recurringExpenses, { maximumFractionDigits: 0 })} planlı</p>
                      </div>
                      <div className="space-y-2">
                        {monthlyReport.userBreakdown.map(item => {
                          const width = Math.min((item.total / Math.max(monthlyReport.expenses, 1)) * 100, 100)
                          return (
                            <div key={item.user.id} className="space-y-1">
                              <div className="flex justify-between text-xs font-bold">
                                <span className="text-gray-600 dark:text-gray-300">{item.user.name}</span>
                                <span className="text-gray-400">{money(item.total, { maximumFractionDigits: 0 })}</span>
                              </div>
                              <div className="h-2 bg-gray-100 dark:bg-slate-900 rounded-full overflow-hidden">
                                <div className="h-full rounded-full bg-indigo-500" style={{ width: `${width}%` }}></div>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {monthlyReport.topTransactions.length > 0 && (
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">En Büyük İşlemler</p>
                      <div className="space-y-2">
                        {monthlyReport.topTransactions.map(item => {
                          return (
                            <div key={`top-${item.id}`} className="flex items-center justify-between gap-3 text-xs">
                              <span className="font-bold text-gray-600 dark:text-gray-300 truncate">{getDisplayDescription(item.description) || 'İşlem'}{renderStatementOwner(item.accountId)}</span>
                              <span className="font-black text-red-500 dark:text-red-400 shrink-0">{money(item.amount, { maximumFractionDigits: 0 })}</span>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

                {/* Transactions List */}
                <div className="space-y-3">
                {monthlyReport.transactions.map(t => {
                    const account = reportAccounts.find(a => a.id === t.accountId)
                    const user = activeUsers.find(u => u.id === account?.userId)
                    return (
                      <div key={t.id} className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-gray-100 dark:border-slate-700 print-transaction">
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 items-start mb-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-bold text-gray-800 dark:text-white text-sm">{getDisplayDescription(t.description) || 'İşlem'}</p>
                              {getRecurringTransactionLabel(t.type) && (
                                <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300 text-[9px] font-black uppercase tracking-wide border border-indigo-100 dark:border-indigo-800/50">{getRecurringTransactionLabel(t.type)}</span>
                              )}
                            </div>
                            <p className="text-xs text-gray-400">{account?.name} • {user?.name}</p>
                          </div>
                          <p className={`max-w-[8.5rem] text-right tabular-nums font-bold text-base ${getTransactionAmountClass(t)}`}>
                            {formatTransactionAmount(t)}
                          </p>
                        </div>
                        <p className="text-xs text-gray-400">{dateLabel(t.date, { day: 'numeric', month: 'long', year: 'numeric' })}</p>
                      </div>
                    )
                  })}
                {monthlyReport.transactions.length === 0 && (
                    <div className="text-center py-20 text-gray-400">
                      <div className="text-6xl mb-4 opacity-50">📄</div>
                      <p className="font-bold">Henüz işlem yok</p>
                      <p className="text-sm mt-1">Yeni işlem eklemek için + butonunu kullanın</p>
                    </div>
                  )}

                {activeTransactions.filter(t => {
                  const matchesUser = extractFilterUser === null || reportAccounts.find(a => a.id === t.accountId)?.userId === extractFilterUser;
                  const isMevcutAy = t.date.startsWith(extractMonth);
                  const isStatus1 = t.status === 1;
                  return matchesUser && isMevcutAy && isStatus1 && isExpenseTransaction(t);
                }).length > 0 && (
                    <div className="print-total hidden mt-6 pt-6 border-t font-black text-xl text-indigo-900 text-right">
                      TOPLAM: {money(
                        activeTransactions
                          .filter(t => {
                            const matchesUser = extractFilterUser === null || reportAccounts.find(a => a.id === t.accountId)?.userId === extractFilterUser;
                            const isMevcutAy = t.date.startsWith(extractMonth);
                            const isStatus1 = t.status === 1;
                            return matchesUser && isMevcutAy && isStatus1 && isExpenseTransaction(t);
                          })
                          .filter(isExpenseTransaction)
                          .reduce((acc, curr) => acc + curr.amount, 0)
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )
      }


      <PortfolioModal
        isOpen={showPortfolioModal}
        onClose={() => setShowPortfolioModal(false)}
        portfolio={portfolio}
        setPortfolio={setPortfolio}
        goldPrices={goldPrices}
        goldFetchError={goldFetchError}
        fetchGoldPrices={fetchGoldPrices}
        lastUpdateTime={lastUpdateTime}
        isSupabaseConfigured={isSupabaseConfigured}
        isBalanceHidden={isBalanceHidden}
        setIsBalanceHidden={setIsBalanceHidden}
        profile={profile}
        money={money}
        currencySymbol={currencySymbol}
        language={language}
      />

      {/* Floating Action Button Removed */}
      <MoneyTipModal
        isOpen={showTipModal}
        onClose={() => setShowTipModal(false)}
        tip={currentTip}
      />

      {/* Password Modal for Reset */}
      {showPasswordModal && (
        <div className="absolute inset-0 z-[70] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-md transition-all" onClick={() => setShowPasswordModal(false)}></div>
          <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full max-w-[340px] rounded-[40px] p-8 relative z-10 animate-scale-up shadow-2xl border border-white/50 dark:border-slate-800/50">
            <div className="text-center mb-8">
              <div className="w-16 h-16 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center mx-auto mb-4">
                <Lock size={32} className="text-red-500" />
              </div>
              <h3 className="text-2xl font-black text-gray-800 dark:text-white mb-2">Şifre Gerekli</h3>
              <p className="text-sm text-gray-500 dark:text-gray-400">Sıfırlama işlemi için şifre giriniz</p>
            </div>

            <input
              type="tel"
              pattern="[0-9]*"
              inputMode="numeric"
              style={{ WebkitTextSecurity: 'disc' }}
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              onKeyPress={(e) => e.key === 'Enter' && handlePasswordSubmit()}
              placeholder="Şifre"
              className="w-full px-6 py-4 rounded-2xl bg-gray-100 dark:bg-slate-800 border-2 border-transparent focus:border-indigo-500 outline-none text-center text-2xl font-bold tracking-widest transition-all mb-6"
              autoFocus
            />

            <div className="flex gap-3">
              <button
                onClick={() => setShowPasswordModal(false)}
                className="flex-1 bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-gray-300 py-4 rounded-2xl font-bold transition-all hover:bg-gray-200 dark:hover:bg-slate-700"
              >
                İptal
              </button>
              <button
                onClick={handlePasswordSubmit}
                className="flex-1 bg-gradient-to-r from-indigo-600 to-violet-600 text-white py-4 rounded-2xl font-bold shadow-lg hover:shadow-xl transition-all active:scale-95"
              >
                Devam
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Reset */}
      {showResetConfirmModal && (
        <div className="absolute inset-0 z-[70] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-md transition-all" onClick={() => setShowResetConfirmModal(false)}></div>
          <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full max-w-[360px] rounded-[40px] p-8 relative z-10 animate-scale-up shadow-2xl border border-white/50 dark:border-slate-800/50">
            <div className="text-center mb-8">
              <div className="w-20 h-20 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center mx-auto mb-4">
                <AlertTriangle size={40} className="text-red-500" />
              </div>
              <h3 className="text-2xl font-black text-gray-800 dark:text-white mb-3">Dikkat!</h3>
              <p className="text-base text-gray-600 dark:text-gray-400 leading-relaxed">
                Bütün <span className="font-bold text-red-500">harcamalar</span>, <span className="font-bold text-red-500">kişiler</span> ve <span className="font-bold text-red-500">kartlar</span> kalıcı olarak silinecek.
              </p>
              <p className="text-sm text-gray-500 dark:text-gray-500 mt-3">
                Bu işlem geri alınamaz!
              </p>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => setShowResetConfirmModal(false)}
                className="flex-1 bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-gray-300 py-4 rounded-2xl font-bold transition-all hover:bg-gray-200 dark:hover:bg-slate-700"
              >
                İptal
              </button>
              <button
                onClick={handleConfirmReset}
                className="flex-1 bg-gradient-to-r from-red-600 to-red-500 text-white py-4 rounded-2xl font-bold shadow-lg hover:shadow-xl transition-all active:scale-95"
              >
                Sıfırla
              </button>
            </div>
          </div>
        </div>
      )}

      {installmentDeleteChoice && (
        <div className="absolute inset-0 z-[90] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-md transition-all" onClick={dismissTransactionDelete}></div>
          <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full max-w-[380px] rounded-[40px] p-8 relative z-10 animate-scale-up shadow-2xl border border-white/50 dark:border-slate-800/50">
            <div className="text-center mb-7">
              <div className="w-20 h-20 bg-amber-100 dark:bg-amber-900/30 rounded-full flex items-center justify-center mx-auto mb-4"><AlertTriangle size={40} className="text-amber-500" /></div>
              <h3 className="text-2xl font-black text-gray-800 dark:text-white mb-3">Diğer taksitler de silinsin mi?</h3>
              <p className="text-base text-gray-600 dark:text-gray-400 leading-relaxed">Bu planın diğer {installmentDeleteChoice.relatedIds.length - 1} taksiti de silinebilir.</p>
            </div>
            <div className="space-y-3">
              <button onClick={() => confirmInstallmentDeleteChoice(true)} className="w-full bg-gradient-to-r from-red-600 to-red-500 text-white py-4 rounded-2xl font-bold shadow-lg hover:shadow-xl transition-all active:scale-95">Evet, tüm taksitleri sil</button>
              <button onClick={() => confirmInstallmentDeleteChoice(false)} className="w-full bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 py-4 rounded-2xl font-bold transition-all hover:bg-amber-100 dark:hover:bg-amber-900/30">Hayır, sadece bunu sil</button>
              <button onClick={dismissTransactionDelete} className="w-full bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-gray-300 py-3 rounded-2xl font-bold transition-all hover:bg-gray-200 dark:hover:bg-slate-700">{t.cancel}</button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Transaction Delete */}
      {showDeleteConfirmModal && !showIncomeModal && (
        <div className="absolute inset-0 z-[80] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-md transition-all" onClick={() => setShowDeleteConfirmModal(false)}></div>
          <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full max-w-[360px] rounded-[40px] p-8 relative z-10 animate-scale-up shadow-2xl border border-white/50 dark:border-slate-800/50">
            <div className="text-center mb-8">
              <div className="w-20 h-20 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center mx-auto mb-4">
                <Trash2 size={40} className="text-red-500" />
              </div>
              <h3 className="text-2xl font-black text-gray-800 dark:text-white mb-3">İşlemi Sil?</h3>
              <p className="text-base text-gray-600 dark:text-gray-400 leading-relaxed">
                Bu işlemi silmek istediğinize emin misiniz?
              </p>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => setShowDeleteConfirmModal(false)}
                className="flex-1 bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-gray-300 py-4 rounded-2xl font-bold transition-all hover:bg-gray-200 dark:hover:bg-slate-700"
              >
                Vazgeç
              </button>
              <button
                onClick={confirmDeleteTransaction}
                className="flex-1 bg-gradient-to-r from-red-600 to-red-500 text-white py-4 rounded-2xl font-bold shadow-lg hover:shadow-xl transition-all active:scale-95"
              >
                Sil
              </button>
            </div>
          </div>
        </div>
      )}

      <FeedbackModal
          isOpen={showFeedbackModal}
          onClose={() => setShowFeedbackModal(false)}
          language={language}
        />

      {/* Success Modal */}
      {showSuccessModal && (
        <div className="absolute inset-0 z-[70] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-md transition-all" onClick={() => setShowSuccessModal(false)}></div>
          <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full max-w-[360px] rounded-[40px] p-8 relative z-10 animate-scale-up shadow-2xl border border-white/50 dark:border-slate-800/50">
            <div className="text-center mb-6">
              <div className="w-20 h-20 bg-green-100 dark:bg-green-900/30 rounded-full flex items-center justify-center mx-auto mb-4 animate-bounce">
                <CheckCircle size={48} className="text-green-500" strokeWidth={2.5} />
              </div>
              <h3 className="text-2xl font-black text-gray-800 dark:text-white mb-3">Başarılı!</h3>
              <p className="text-base text-gray-600 dark:text-gray-400 leading-relaxed">
                {successMessage}
              </p>
            </div>

            <button
              onClick={() => setShowSuccessModal(false)}
              className="w-full bg-gradient-to-r from-green-600 to-green-500 text-white py-4 rounded-2xl font-bold shadow-lg hover:shadow-xl transition-all active:scale-95"
            >
              Tamam
            </button>
          </div>
        </div>
      )}


      {showReminderModal && (
        <ReminderModal
            events={upcomingEvents}
            onClose={() => setShowReminderModal(false)}
            language={language}
          />
      )}

      {assistant}
      <SettingsModal
        isOpen={showSettingsModal}
        onClose={() => setShowSettingsModal(false)}
        onOpenUsers={() => { setShowUserModal(true); setIsMenuOpen(false); }}
        onOpenCards={() => setShowCardsModal(true)}
        onOpenLimit={() => { setShowLimitModal(true); setIsMenuOpen(false); }}
        onOpenIncome={() => { setEditingTransaction(null); setIncomeDate(formatDateKey(getIstanbulToday())); setShowIncomeModal(true); }}
        onResetAll={handleResetAllData}
        isFamilyAdmin={isFamilyAdmin}
        language={language}
        setLanguage={setLanguage}
        currency={currency}
        setCurrency={setCurrency}
        onExportData={handleExportData}
      />
      {renderIncomeModal()}

      <FamilyModal
        isOpen={showFamilyModal}
        onClose={() => setShowFamilyModal(false)}
        profile={profile}
        onSwitchFamily={handleSwitchFamily}
        onSignOut={signOut}
        language={language}
      />

      {/* Switch Family Confirmation Modal */}
      {showSwitchFamilyModal && (
        <div className="absolute inset-0 z-[130] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-md transition-all" onClick={() => setShowSwitchFamilyModal(false)}></div>
          <div className="bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl w-full max-w-[360px] rounded-[40px] p-8 relative z-10 animate-scale-up shadow-2xl border border-white/50 dark:border-slate-800/50">
            <div className="text-center mb-8">
              <div className="w-20 h-20 bg-indigo-100 dark:bg-indigo-900/30 rounded-full flex items-center justify-center mx-auto mb-4">
                <Users size={40} className="text-indigo-500" />
              </div>
              <h3 className="text-2xl font-black text-gray-800 dark:text-white mb-3">Aileyi Değiştir?</h3>
              <p className="text-base text-gray-600 dark:text-gray-400 leading-relaxed">
                Mevcut aile grubundan ayrılıp başka bir gruba geçmek istediğinize emin misiniz?
              </p>
              <p className="text-xs text-gray-400 mt-4 px-4">
                Mevcut grubunuzun bilgilerini tekrar girmek için davet koduna ihtiyacınız olacak.
              </p>
            </div>

            <div className="flex gap-3">
              <button
                onClick={() => setShowSwitchFamilyModal(false)}
                className="flex-1 bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-gray-300 py-4 rounded-2xl font-bold transition-all hover:bg-gray-200 dark:hover:bg-slate-700"
              >
                Vazgeç
              </button>
              <button
                onClick={confirmSwitchFamily}
                className="flex-1 bg-gradient-to-r from-indigo-600 to-violet-600 text-white py-4 rounded-2xl font-bold shadow-lg hover:shadow-xl transition-all active:scale-95"
              >
                Değiştir
              </button>
            </div>
          </div>
        </div>
      )}
    </div >

  )
}

export default App
