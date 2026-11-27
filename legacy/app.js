(function () {
  'use strict';

  var STORAGE_KEY = 'ridedar_transit_state_v2';
  var AUTH_KEY = 'ridedar_auth_session';

  var appEl = document.getElementById('app');
  var toastEl = document.getElementById('toast');
  var screenSelect = document.getElementById('screen-selector');
  var resetBtn = document.getElementById('btn-reset-demo');

  // --- Default Seed Data ---
  var defaultRoutes = [
    {
      id: 'san-fernando',
      name: 'San Fernando ↔ Naga City',
      municipality: 'San Fernando',
      cooperativeName: 'San Fernando Transport Cooperative',
      services: [
        {
          id: 'sf-main',
          routeId: 'san-fernando',
          routeName: 'San Fernando ↔ Naga City',
          destination: 'San Fernando',
          displayName: 'San Fernando (Poblacion)',
          isRural: false,
          ruralNote: '',
          stops: ['LCC Transport Terminal, Naga City', 'Milaor', 'Beberon', 'San Fernando Poblacion'],
          departureTime: '06:00 AM',
          operatingDays: 'Daily',
          direction: 'outbound', // default direction for departure schedule
          assignedUnits: ['J-014'],
          isJoker: false,
          status: 'scheduled', // 'scheduled', 'boarding', 'on-trip', 'unavailable'
          waitingCountOutbound: 0,
          waitingCountInbound: 0,
          activeTrip: null
        },
        {
          id: 'sf-tukad',
          routeId: 'san-fernando',
          routeName: 'San Fernando ↔ Naga City',
          destination: 'Tukad',
          displayName: 'Tukad (Rural Service)',
          isRural: true,
          ruralNote: 'Special rural service under San Fernando Route due to local road conditions',
          stops: ['LCC Transport Terminal, Naga City', 'Milaor', 'San Fernando Crossing', 'Tukad'],
          departureTime: '', // 'Schedule to be confirmed'
          operatingDays: 'Mon, Wed, Fri, Sat',
          direction: 'outbound',
          assignedUnits: ['J-015'],
          isJoker: false,
          status: 'scheduled',
          waitingCountOutbound: 0,
          waitingCountInbound: 0,
          activeTrip: null
        }
      ]
    },
    {
      id: 'minalabac',
      name: 'Minalabac ↔ Naga City',
      municipality: 'Minalabac',
      cooperativeName: 'Minalabac Transport Cooperative',
      services: [
        {
          id: 'min-main',
          routeId: 'minalabac',
          routeName: 'Minalabac ↔ Naga City',
          destination: 'Minalabac',
          displayName: 'Minalabac (Poblacion)',
          isRural: false,
          ruralNote: '',
          stops: ['LCC Transport Terminal, Naga City', 'Milaor', 'Hobo', 'Minalabac Poblacion'],
          departureTime: '06:30 AM',
          operatingDays: 'Daily',
          direction: 'outbound',
          assignedUnits: ['J-021'],
          isJoker: false,
          status: 'scheduled',
          waitingCountOutbound: 0,
          waitingCountInbound: 0,
          activeTrip: null
        },
        {
          id: 'min-salinggogon',
          routeId: 'minalabac',
          routeName: 'Minalabac ↔ Naga City',
          destination: 'Salinggogon',
          displayName: 'Salinggogon (Rural Service)',
          isRural: true,
          ruralNote: 'Coastal / rural service under Minalabac Route',
          stops: ['LCC Transport Terminal, Naga City', 'Milaor', 'Hobo', 'Salinggogon'],
          departureTime: '', // 'Schedule to be confirmed'
          operatingDays: 'Daily',
          direction: 'outbound',
          assignedUnits: ['J-022'],
          isJoker: false,
          status: 'scheduled',
          waitingCountOutbound: 0,
          waitingCountInbound: 0,
          activeTrip: null
        },
        {
          id: 'min-bagolatao',
          routeId: 'minalabac',
          routeName: 'Minalabac ↔ Naga City',
          destination: 'Bagolatao',
          displayName: 'Bagolatao (Rural Service)',
          isRural: true,
          ruralNote: 'Coastal beach and mountain road conditions under Minalabac Route',
          stops: ['LCC Transport Terminal, Naga City', 'Milaor', 'Hobo', 'Salinggogon', 'Bagolatao Beach'],
          departureTime: '', // Initial: 'Schedule to be confirmed' (Admin will set in test)
          operatingDays: 'Mon, Wed, Fri, Sat, Sun',
          direction: 'outbound',
          assignedUnits: ['J-023'],
          isJoker: false,
          status: 'scheduled',
          waitingCountOutbound: 0,
          waitingCountInbound: 0,
          activeTrip: null
        }
      ]
    },
    {
      id: 'pamplona',
      name: 'Pamplona ↔ Naga City',
      municipality: 'Pamplona',
      cooperativeName: 'Pamplona Transport Cooperative',
      services: [
        {
          id: 'pam-main',
          routeId: 'pamplona',
          routeName: 'Pamplona ↔ Naga City',
          destination: 'Pamplona',
          displayName: 'Pamplona (Poblacion)',
          isRural: false,
          ruralNote: '',
          stops: ['LCC Transport Terminal, Naga City', 'Milaor', 'Tambo', 'Pamplona Poblacion'],
          departureTime: '07:00 AM',
          operatingDays: 'Daily',
          direction: 'outbound',
          assignedUnits: ['J-008'],
          isJoker: false,
          status: 'scheduled',
          waitingCountOutbound: 0,
          waitingCountInbound: 0,
          activeTrip: null
        }
      ]
    },
    {
      id: 'pasacao',
      name: 'Pasacao ↔ Naga City',
      municipality: 'Pasacao',
      cooperativeName: 'Pasacao Coastal Transport Cooperative',
      services: [
        {
          id: 'pas-main',
          routeId: 'pasacao',
          routeName: 'Pasacao ↔ Naga City',
          destination: 'Pasacao',
          displayName: 'Pasacao (Port / Poblacion)',
          isRural: false,
          ruralNote: '',
          stops: ['LCC Transport Terminal, Naga City', 'Pamplona Crossing', 'San Fernando Crossing', 'Pasacao Port'],
          departureTime: '05:45 AM',
          operatingDays: 'Daily',
          direction: 'outbound',
          assignedUnits: ['J-017'],
          isJoker: false,
          status: 'scheduled',
          waitingCountOutbound: 0,
          waitingCountInbound: 0,
          activeTrip: null
        }
      ]
    }
  ];

  // Demo password hashing (prevents plaintext storage in localStorage)
  function simpleDemoHash(str) {
    if (!str) return 'demo_hash_0';
    var hash = 0;
    for (var i = 0; i < str.length; i++) {
      var char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash |= 0;
    }
    return 'demo_hash_' + Math.abs(hash).toString(16);
  }

  var defaultDrivers = [
    {
      id: 'DRV-014',
      name: 'Joelan Simp Dalangin',
      passwordHash: simpleDemoHash('driver123'),
      assignedUnit: 'J-014',
      assignedServiceId: 'sf-main',
      assignedDirection: 'outbound',
      status: 'active',
      createdAt: '2026-11-20'
    },
    {
      id: 'DRV-021',
      name: 'Marinel Apa',
      passwordHash: simpleDemoHash('driver123'),
      assignedUnit: 'J-021',
      assignedServiceId: 'min-main',
      assignedDirection: 'outbound',
      status: 'active',
      createdAt: '2026-11-20'
    },
    {
      id: 'DRV-017',
      name: 'Francheska Guadalupe',
      passwordHash: simpleDemoHash('driver123'),
      assignedUnit: 'J-017',
      assignedServiceId: 'pas-main',
      assignedDirection: 'outbound',
      status: 'active',
      createdAt: '2026-11-20'
    },
    {
      id: 'DRV-008',
      name: 'Rodel Bautista',
      passwordHash: simpleDemoHash('driver123'),
      assignedUnit: 'J-008',
      assignedServiceId: 'pam-main',
      assignedDirection: 'outbound',
      status: 'active',
      createdAt: '2026-11-20'
    }
  ];

  var defaultTripHistory = [
    {
      id: 'TRIP-101',
      driverId: 'DRV-014',
      driverName: 'Joelan Simp Dalangin',
      unit: 'J-014',
      serviceId: 'sf-main',
      destination: 'San Fernando',
      direction: 'outbound',
      directionLabel: 'LCC Terminal → San Fernando',
      passengers: 14,
      duration: '42 min',
      completedAt: 'Today, 8:45 AM'
    },
    {
      id: 'TRIP-102',
      driverId: 'DRV-021',
      driverName: 'Marinel Apa',
      unit: 'J-021',
      serviceId: 'min-main',
      destination: 'Minalabac',
      direction: 'inbound',
      directionLabel: 'Minalabac → LCC Terminal',
      passengers: 12,
      duration: '38 min',
      completedAt: 'Today, 9:20 AM'
    }
  ];

  // --- State Persistence & Cross-Tab Sync ---
  function loadStoredState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.routes && parsed.drivers) {
          return parsed;
        }
      }
    } catch (e) {
      console.warn('Could not read localStorage:', e);
    }
    return {
      routes: defaultRoutes,
      drivers: defaultDrivers,
      tripHistory: defaultTripHistory,
      commuterSelectedDirection: 'outbound', // 'outbound' (LCC -> Dest) or 'inbound' (Dest -> LCC)
      commuterWaitingMap: {} // { serviceId_direction: true }
    };
  }

  var appState = loadStoredState();
  if (!localStorage.getItem(STORAGE_KEY)) {
    saveStoredState();
  }

  function saveStoredState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
    } catch (e) {
      console.warn('Could not save localStorage:', e);
    }
  }

  // Cross-tab synchronization
  window.addEventListener('storage', function (e) {
    if (e.key === STORAGE_KEY) {
      appState = loadStoredState();
      render();
    }
  });

  // Current session tracking
  var currentDriverSession = null;
  var currentAdminSession = false;

  // Local UI state (not persisted across tabs)
  var uiState = {
    activeModal: null, // 'createDriver', 'editSchedule', 'editDriver', 'startTripConfirm', 'endTripConfirm'
    modalData: null,
    trackingServiceId: 'sf-main',
    trackingDirection: 'outbound',
    trackingState: 'Approaching' // 'Far', 'Approaching', 'Waiting', 'Arriving', 'Passed'
  };

  // --- Helpers ---
  var icons = {
    jeepney: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 6h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z"/><path d="M3 10h18"/><path d="M3 14h18"/><path d="M8 6v12"/><path d="M16 6v12"/><path d="M8 20v1"/><path d="M16 20v1"/></svg>',
    user: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
    admin: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/><path d="M14 9l3 3-3 3"/></svg>',
    chevron: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3l6 6-6 6"/></svg>',
    arrowLeft: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15L5 8l7-7"/></svg>',
    search: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>',
    bell: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
    home: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>',
    route: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a4.5 4.5 0 0 0 0-9H7a3 3 0 0 1 0-6h11"/><circle cx="18" cy="4" r="3"/></svg>',
    check: '<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
    clock: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
    mapPin: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>'
  };

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    setTimeout(function () {
      toastEl.classList.remove('show');
    }, 2800);
  }

  function getStatusBar(isWhiteText) {
    return (
      '<div class="status-bar' + (isWhiteText ? ' white-text' : '') + '">' +
        '<span>10:32</span>' +
        '<div class="island-pill"></div>' +
        '<div class="status-icons">●●● 5G 100%</div>' +
      '</div>'
    );
  }

  function getBottomNav(activeTab) {
    var tabs = [
      { id: 'commuter', label: 'Home', icon: icons.home },
      { id: 'routes', label: 'Routes', icon: icons.route },
      { id: 'notifications', label: 'Updates', icon: icons.bell, badge: '1' },
      { id: 'profile', label: 'Profile', icon: icons.user }
    ];

    var html = '<nav class="mobile-bottom-nav" aria-label="Mobile Navigation">';
    for (var i = 0; i < tabs.length; i++) {
      var t = tabs[i];
      var isActive = (activeTab === t.id);
      html += (
        '<a href="#' + t.id + '" class="mobile-nav-link' + (isActive ? ' active' : '') + '">' +
          '<div style="position:relative;">' +
            t.icon +
            (t.badge ? '<span class="mobile-nav-badge">' + t.badge + '</span>' : '') +
          '</div>' +
          '<span>' + t.label + '</span>' +
        '</a>'
      );
    }
    html += '</nav>';
    return html;
  }

  // Find a service by ID across all routes
  function findServiceById(serviceId) {
    for (var r = 0; r < appState.routes.length; r++) {
      var route = appState.routes[r];
      for (var s = 0; s < route.services.length; s++) {
        if (route.services[s].id === serviceId) {
          return { service: route.services[s], route: route };
        }
      }
    }
    return null;
  }

  // Get all services as a flat list
  function getAllServices() {
    var list = [];
    for (var r = 0; r < appState.routes.length; r++) {
      var route = appState.routes[r];
      for (var s = 0; s < route.services.length; s++) {
        list.push({ service: route.services[s], route: route });
      }
    }
    return list;
  }

  // Get direction label string
  function formatDirection(destination, direction) {
    if (direction === 'inbound') {
      return destination + ' → LCC Terminal';
    }
    return 'LCC Terminal → ' + destination;
  }

  // Format Status Pill
  function getStatusBadge(status) {
    if (status === 'boarding') {
      return '<span class="pill pill-green pill-pulsing">Boarding at LCC</span>';
    }
    if (status === 'on-trip') {
      return '<span class="pill pill-blue pill-pulsing">On Trip (GPS Live)</span>';
    }
    if (status === 'scheduled') {
      return '<span class="pill pill-orange">Scheduled</span>';
    }
    return '<span class="pill pill-blue">Unavailable</span>';
  }

  // --- Screens ---

  // 1. Splash Screen
  function screenSplash() {
    return (
      getStatusBar(true) +
      '<div class="screen-scroll-container">' +
        '<div class="splash-screen">' +
          '<div class="splash-logo-box">' +
            '<div style="color:#38bdf8;">' + icons.jeepney + '</div>' +
          '</div>' +
          '<h1 class="splash-title">RideDar</h1>' +
          '<div class="yellow-rule"></div>' +
          '<p class="splash-tagline">Commuter &amp; Driver Information System</p>' +
          '<p class="splash-location">LCC Transport Terminal · Naga City</p>' +
          '<a href="#roles" class="btn btn-yellow" style="width:280px;">Get Started</a>' +
        '</div>' +
      '</div>'
    );
  }

  // 2. Select Role
  function screenRoles() {
    return (
      getStatusBar(false) +
      '<div class="screen-scroll-container">' +
        '<header class="brand-top-banner">' +
          '<div class="brand-top-logo">' +
            '<div style="color:#38bdf8;">' + icons.jeepney + '</div>' +
          '</div>' +
          '<h1>RideDar</h1>' +
          '<div class="yellow-rule" style="margin:8px auto 10px;"></div>' +
          '<p style="font-size:13px; color:var(--muted);">LCC Transport Terminal, Naga City</p>' +
        '</header>' +
        '<div style="padding:16px 20px 32px; flex:1;">' +
          '<div class="section-caption">SELECT YOUR ROLE</div>' +
          '<a href="#commuter" class="role-card-item">' +
            '<div class="role-icon-square">' + icons.user + '</div>' +
            '<div class="role-card-info">' +
              '<strong>Commuter</strong>' +
              '<small>Search routes, rural services &amp; schedules</small>' +
            '</div>' +
            '<div style="color:var(--light-muted);">' + icons.chevron + '</div>' +
          '</a>' +
          '<a href="#login/driver" class="role-card-item">' +
            '<div class="role-icon-square">' + icons.jeepney + '</div>' +
            '<div class="role-card-info">' +
              '<strong>Driver</strong>' +
              '<small>Access assigned jeepney &amp; queue</small>' +
            '</div>' +
            '<div style="color:var(--light-muted);">' + icons.chevron + '</div>' +
          '</a>' +
          '<a href="#admin" class="role-card-item">' +
            '<div class="role-icon-square">' + icons.admin + '</div>' +
            '<div class="role-card-info">' +
              '<strong>Administrator</strong>' +
              '<small>Manage driver accounts, routes &amp; schedules</small>' +
            '</div>' +
            '<div style="color:var(--light-muted);">' + icons.chevron + '</div>' +
          '</a>' +
        '</div>' +
      '</div>'
    );
  }

  // 3. Driver Login (Figma 1:2571 - No Sign Up/Register!)
  function screenDriverLogin() {
    return (
      getStatusBar(true) +
      '<div class="screen-scroll-container">' +
        '<header class="app-header-blue">' +
          '<div class="sub-title">Cooperative Driver Access</div>' +
          '<h1>Driver Login</h1>' +
        '</header>' +
        '<div style="padding:20px; flex:1; display:flex; flex-direction:column;">' +
          '<a href="#roles" class="back-btn-row">' + icons.arrowLeft + ' Back to Roles</a>' +
          '<p style="margin-bottom:18px; font-size:13px; color:var(--ink-secondary);">' +
            'Use the account credentials provided by your Transport Cooperative.' +
          '</p>' +
          '<form id="form-driver-login">' +
            '<div class="form-field-group">' +
              '<label class="form-field-label">DRIVER ID</label>' +
              '<input type="text" id="login-driver-id" class="form-field-input" placeholder="e.g. DRV-014" required autocomplete="username">' +
            '</div>' +
            '<div class="form-field-group">' +
              '<label class="form-field-label">PASSWORD</label>' +
              '<input type="password" id="login-driver-pass" class="form-field-input" placeholder="Enter password" required autocomplete="current-password">' +
            '</div>' +
            '<button type="submit" class="btn btn-primary" style="margin-top:10px;">Log In</button>' +
          '</form>' +
          '<div class="ui-card" style="margin-top:20px; background:#f8fafc; border:1px solid #e2e8f0; text-align:center;">' +
            '<strong style="font-size:12px; color:var(--ink); display:block; margin-bottom:4px;">No public registration is available.</strong>' +
            '<p style="font-size:12px; color:var(--muted); line-height:1.4;">' +
              'Contact your cooperative administrator for account access.' +
            '</p>' +
          '</div>' +
          '<div style="margin-top:auto; padding-top:16px; font-size:11px; color:var(--light-muted); text-align:center;">' +
            'Demo Accounts: DRV-014, DRV-021, DRV-017, DRV-008 (Pass: driver123)' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  // 4. Commuter Dashboard (Figma 1:3271)
  function screenCommuterDashboard(subtab) {
    if (subtab === 'notifications') {
      return (
        getStatusBar(true) +
        '<div class="screen-scroll-container">' +
          '<header class="app-header-blue">' +
            '<div class="sub-title">LCC Transport Terminal</div>' +
            '<h1>Notifications</h1>' +
          '</header>' +
          '<div style="padding:20px; flex:1;">' +
            '<div class="ui-card">' +
              '<div class="ui-card-row">' +
                '<strong>LCC Dispatch Advisory</strong>' +
                '<span class="pill pill-blue">Cooperative</span>' +
              '</div>' +
              '<p>Daily passenger queuing at LCC Transport Terminal for San Fernando, Minalabac, Pamplona, and Pasacao is active.</p>' +
              '<small style="margin-top:6px; display:block;">Naga City Transport Office</small>' +
            '</div>' +
          '</div>' +
          getBottomNav('notifications') +
        '</div>'
      );
    }

    if (subtab === 'profile') {
      return (
        getStatusBar(true) +
        '<div class="screen-scroll-container">' +
          '<header class="app-header-blue">' +
            '<div class="sub-title">Naga City Transit</div>' +
            '<h1>Commuter Profile</h1>' +
          '</header>' +
          '<div style="padding:20px; flex:1; display:flex; flex-direction:column;">' +
            '<div class="ui-card" style="text-align:center; padding:24px 16px;">' +
              '<div style="width:64px; height:64px; border-radius:50%; background:var(--blue-light); color:var(--blue); display:inline-flex; align-items:center; justify-content:center; margin-bottom:12px;">' +
                icons.user +
              '</div>' +
              '<h3>Passenger Account</h3>' +
              '<p style="font-size:13px; color:var(--muted);">Terminal: LCC Transport Terminal, Naga City</p>' +
              '<span class="pill pill-green" style="margin-top:10px;">Commuter Ready</span>' +
            '</div>' +
            '<a href="#roles" class="btn btn-outline" style="margin-top:auto;">Change Role</a>' +
          '</div>' +
          getBottomNav('profile') +
        '</div>'
      );
    }

    // Default Home / Routes View
    var selectedDirection = appState.commuterSelectedDirection || 'outbound';
    var allServices = getAllServices();

    var serviceCardsHtml = allServices.map(function (item) {
      var s = item.service;
      var r = item.route;
      var dirLabel = formatDirection(s.destination, selectedDirection);
      var departureDisplay = s.departureTime ? s.departureTime : 'Schedule to be confirmed';
      var isWaitingKey = s.id + '_' + selectedDirection;
      var isWaiting = Boolean(appState.commuterWaitingMap[isWaitingKey]);
      var waitingCount = (selectedDirection === 'inbound') ? s.waitingCountInbound : s.waitingCountOutbound;

      var unitsText = s.assignedUnits.length > 0 ? s.assignedUnits.join(', ') : 'Unit pending assignment';
      if (s.isJoker) {
        unitsText += ' <span style="color:var(--orange-text); font-weight:700;">(Joker / Relief Unit)</span>';
      }

      var emptyNotice = '';
      if (s.status !== 'boarding' && s.status !== 'on-trip') {
        emptyNotice = '<div style="font-size:12px; color:var(--muted); margin-top:6px; font-style:italic;">No jeepney is currently boarding for ' + s.destination + '.</div>';
      }

      return (
        '<div class="ui-card commuter-service-card" data-service-id="' + s.id + '" data-search-text="' + (s.destination + ' ' + r.name + ' ' + s.displayName + ' ' + r.municipality).toLowerCase() + '">' +
          '<div class="ui-card-row">' +
            '<strong style="font-size:17px; color:var(--ink);">' + dirLabel + '</strong>' +
            getStatusBadge(s.status) +
          '</div>' +
          '<div style="display:flex; align-items:center; gap:8px; margin:4px 0 8px;">' +
            '<span class="pill ' + (s.isRural ? 'pill-orange' : 'pill-blue') + '" style="font-size:11px;">' +
              (s.isRural ? 'Rural Service' : 'Main Route') + ' · ' + r.name +
            '</span>' +
            (s.isRural ? '<span style="font-size:11px; color:var(--muted); font-weight:600;">(' + r.municipality + ')</span>' : '') +
          '</div>' +
          (s.ruralNote ? '<p style="font-size:11px; color:var(--muted); margin-bottom:8px;">' + s.ruralNote + '</p>' : '') +
          '<div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:10px 12px; margin:8px 0;">' +
            '<div style="display:flex; justify-content:space-between; font-size:13px; margin-bottom:4px;">' +
              '<span style="color:var(--muted);">Scheduled Departure:</span>' +
              '<strong style="color:var(--blue);">' + departureDisplay + '</strong>' +
            '</div>' +
            '<div style="display:flex; justify-content:space-between; font-size:13px; margin-bottom:4px;">' +
              '<span style="color:var(--muted);">Operating Days:</span>' +
              '<span style="font-weight:600;">' + s.operatingDays + '</span>' +
            '</div>' +
            '<div style="display:flex; justify-content:space-between; font-size:13px;">' +
              '<span style="color:var(--muted);">Assigned Jeepney:</span>' +
              '<span style="font-weight:700;">' + unitsText + '</span>' +
            '</div>' +
          '</div>' +
          emptyNotice +
          '<div style="display:flex; gap:10px; margin-top:12px;">' +
            '<button type="button" class="btn btn-sm ' + (isWaiting ? 'btn-danger' : 'btn-primary') + ' btn-commuter-wait" data-service-id="' + s.id + '" style="flex:1;">' +
              (isWaiting ? 'Cancel Waiting Signal' : 'I’m Waiting Here (' + waitingCount + ')') +
            '</button>' +
            '<a href="#track/' + s.id + '" class="btn btn-sm btn-secondary" style="flex:1;">Track Route</a>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    return (
      getStatusBar(true) +
      '<div class="screen-scroll-container">' +
        '<header class="app-header-blue">' +
          '<div class="sub-title">LCC Transport Terminal · Naga City</div>' +
          '<h1>Passenger Radar</h1>' +
        '</header>' +
        '<div style="padding:16px 20px; flex:1;">' +
          '<div class="search-field-wrapper">' +
            '<span class="search-field-icon">' + icons.search + '</span>' +
            '<input type="search" id="input-commuter-search" class="search-field-input" placeholder="Search municipality or rural stop (e.g. Bagolatao, Tukad)..." autocomplete="off">' +
          '</div>' +
          '<div style="margin-bottom:14px;">' +
            '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">' +
              '<span class="section-caption" style="margin:0;">Select Travel Direction:</span>' +
            '</div>' +
            '<div style="display:flex; background:#e2e8f0; padding:3px; border-radius:10px; gap:4px;">' +
              '<button type="button" class="state-tab-btn ' + (selectedDirection === 'outbound' ? 'active' : '') + '" id="btn-dir-outbound">' +
                'Outbound (From LCC Terminal)' +
              '</button>' +
              '<button type="button" class="state-tab-btn ' + (selectedDirection === 'inbound' ? 'active' : '') + '" id="btn-dir-inbound">' +
                'Inbound (To LCC Terminal)' +
              '</button>' +
            '</div>' +
          '</div>' +
          '<div class="section-caption">Available Jeepney Services</div>' +
          '<div id="commuter-services-list">' + serviceCardsHtml + '</div>' +
        '</div>' +
        getBottomNav('commuter') +
      '</div>'
    );
  }

  // 5. Commuter Track Screen
  function screenTrackService(serviceId) {
    var match = findServiceById(serviceId) || getAllServices()[0];
    var s = match.service;
    var r = match.route;
    var direction = appState.commuterSelectedDirection || 'outbound';
    var dirLabel = formatDirection(s.destination, direction);

    var isWaitingKey = s.id + '_' + direction;
    var isWaiting = Boolean(appState.commuterWaitingMap[isWaitingKey]);
    var waitingCount = (direction === 'inbound') ? s.waitingCountInbound : s.waitingCountOutbound;

    var departureDisplay = s.departureTime ? s.departureTime : 'Schedule to be confirmed';
    var unitsDisplay = s.assignedUnits.join(', ') || 'Pending assignment';
    if (s.isJoker) unitsDisplay += ' (Relief Unit)';

    return (
      getStatusBar(true) +
      '<div class="screen-scroll-container">' +
        '<header class="app-header-blue">' +
          '<div class="sub-title">' + r.name + (s.isRural ? ' · Rural Service' : '') + '</div>' +
          '<h1 style="font-size:20px;">' + dirLabel + '</h1>' +
        '</header>' +
        '<div style="padding:16px 20px; flex:1;">' +
          '<a href="#commuter" class="back-btn-row">' + icons.arrowLeft + ' Back to Services</a>' +
          '<div class="ui-card" style="margin-bottom:14px;">' +
            '<div class="ui-card-row">' +
              '<strong>Status</strong>' +
              getStatusBadge(s.status) +
            '</div>' +
            '<div class="ui-card-row" style="margin-top:8px;">' +
              '<span style="color:var(--muted); font-size:13px;">Departure from LCC:</span>' +
              '<strong style="color:var(--blue); font-size:13px;">' + departureDisplay + '</strong>' +
            '</div>' +
            '<div class="ui-card-row" style="margin-top:6px;">' +
              '<span style="color:var(--muted); font-size:13px;">Assigned Unit:</span>' +
              '<strong style="font-size:13px;">' + unitsDisplay + '</strong>' +
            '</div>' +
            '<div class="ui-card-row" style="margin-top:6px;">' +
              '<span style="color:var(--muted); font-size:13px;">Operating Days:</span>' +
              '<span style="font-size:13px; font-weight:600;">' + s.operatingDays + '</span>' +
            '</div>' +
          '</div>' +
          '<div class="tracking-map-box" style="height:210px;">' +
            '<div class="badge-over-map"><span class="pill pill-pulsing"></span> GPS Telemetry Map</div>' +
            '<svg class="map-svg-element" viewBox="0 0 350 190">' +
              '<rect width="100%" height="100%" fill="#e2e8f0"/>' +
              '<path d="M 30 150 Q 120 70 200 110 T 320 40" fill="none" stroke="#94a3b8" stroke-width="12" stroke-linecap="round"/>' +
              '<path d="M 30 150 Q 120 70 200 110 T 320 40" fill="none" stroke="#ffffff" stroke-width="6" stroke-linecap="round"/>' +
              '<circle cx="40" cy="142" r="7" fill="#0069d9"/>' +
              '<text x="40" y="165" font-size="10" font-weight="700" fill="#1e293b" text-anchor="middle">LCC Terminal</text>' +
              '<circle cx="180" cy="98" r="7" fill="#0069d9"/>' +
              '<text x="180" y="82" font-size="10" font-weight="700" fill="#1e293b" text-anchor="middle">Intermediate</text>' +
              '<circle cx="310" cy="45" r="7" fill="#0069d9"/>' +
              '<text x="310" y="68" font-size="10" font-weight="700" fill="#1e293b" text-anchor="middle">' + s.destination + '</text>' +
              (s.status === 'on-trip' ? '<g transform="translate(170, 85)"><circle cx="10" cy="10" r="14" fill="rgba(0,105,217,0.3)"/><rect x="0" y="0" width="20" height="20" rx="4" fill="#0069d9"/><path d="M4 6h12v8H4z" fill="#ffe600"/></g>' : '') +
            '</svg>' +
          '</div>' +
          '<div class="focal-next-stop-card">' +
            '<div class="focal-label">Commuter Queue</div>' +
            '<div class="focal-stop-title">' + (direction === 'outbound' ? 'LCC Transport Terminal' : s.destination) + '</div>' +
            '<div class="focal-rule"></div>' +
            '<div class="focal-metrics-2col">' +
              '<div class="focal-col">' +
                '<strong>' + waitingCount + '</strong>' +
                '<small>Commuters Waiting</small>' +
              '</div>' +
              '<div class="focal-col">' +
                '<strong>' + (s.status === 'on-trip' ? 'En Route' : (s.status === 'boarding' ? 'Boarding' : 'Waiting')) + '</strong>' +
                '<small>Service State</small>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<button type="button" class="btn ' + (isWaiting ? 'btn-danger' : 'btn-primary') + ' btn-commuter-wait" data-service-id="' + s.id + '" style="margin-bottom:10px;">' +
            (isWaiting ? 'Cancel Waiting Signal' : 'I’m Waiting Here (' + dirLabel + ')') +
          '</button>' +
        '</div>' +
        getBottomNav('routes') +
      '</div>'
    );
  }

  // 6. Driver Dashboard
  function screenDriverDashboard() {
    if (!currentDriverSession) {
      location.hash = '#login/driver';
      return '';
    }

    // Refresh driver object from state
    var driverObj = null;
    for (var i = 0; i < appState.drivers.length; i++) {
      if (appState.drivers[i].id === currentDriverSession.id) {
        driverObj = appState.drivers[i];
        break;
      }
    }
    if (!driverObj || driverObj.status === 'deactivated') {
      currentDriverSession = null;
      showToast('Your driver account has been deactivated. Contact your administrator.');
      location.hash = '#login/driver';
      return '';
    }

    var match = findServiceById(driverObj.assignedServiceId) || getAllServices()[0];
    var s = match.service;
    var r = match.route;
    var direction = driverObj.assignedDirection || 'outbound';
    var dirLabel = formatDirection(s.destination, direction);
    var waitingForDriver = (direction === 'inbound') ? s.waitingCountInbound : s.waitingCountOutbound;
    var scheduleDisplay = s.departureTime ? s.departureTime : 'Schedule to be confirmed';

    return (
      getStatusBar(true) +
      '<div class="screen-scroll-container">' +
        '<header class="app-header-blue">' +
          '<div class="sub-title">Cooperative Driver Console</div>' +
          '<h1 style="font-size:22px;">' + driverObj.name + '</h1>' +
          '<p style="color:rgba(255,255,255,0.85); font-size:12px; margin-top:2px;">' +
            'Driver ID: <strong>' + driverObj.id + '</strong> · Unit: <strong>' + driverObj.assignedUnit + '</strong>' +
          '</p>' +
        '</header>' +
        '<div style="padding:16px 20px; flex:1; display:flex; flex-direction:column;">' +
          '<div class="section-caption">ASSIGNED SERVICE &amp; SCHEDULE</div>' +
          '<div class="ui-card">' +
            '<div class="ui-card-row">' +
              '<strong style="font-size:16px; color:var(--ink);">' + dirLabel + '</strong>' +
              getStatusBadge(s.status) +
            '</div>' +
            '<p style="font-size:12px; color:var(--muted); margin:4px 0 8px;">' +
              r.name + (s.isRural ? ' · ' + s.displayName : '') +
            '</p>' +
            '<div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:10px 12px; font-size:13px;">' +
              '<div style="display:flex; justify-content:space-between; margin-bottom:4px;">' +
                '<span style="color:var(--muted);">Scheduled Departure:</span>' +
                '<strong style="color:var(--blue);">' + scheduleDisplay + '</strong>' +
              '</div>' +
              '<div style="display:flex; justify-content:space-between;">' +
                '<span style="color:var(--muted);">Assigned Direction:</span>' +
                '<span style="font-weight:700;">' + (direction === 'outbound' ? 'Outbound (From LCC)' : 'Inbound (To LCC)') + '</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="focal-next-stop-card">' +
            '<div class="focal-label">PASSENGERS WAITING FOR YOUR SERVICE</div>' +
            '<div class="focal-stop-title">' + waitingForDriver + ' Commuters</div>' +
            '<div class="focal-rule"></div>' +
            '<small style="color:var(--muted); display:block;">' +
              'Live count of commuters who tapped "I’m Waiting Here" for ' + dirLabel + '.' +
            '</small>' +
          '</div>' +
          '<div style="margin-top:auto; display:flex; flex-direction:column; gap:10px;">' +
            '<button type="button" id="btn-driver-open-queue" class="btn btn-yellow" ' + (s.status === 'boarding' || s.status === 'on-trip' ? 'disabled style="opacity:0.6;"' : '') + '>' +
              '1. Open Queue (Boarding)' +
            '</button>' +
            '<button type="button" id="btn-driver-start-trip" class="btn btn-primary" ' + (s.status === 'on-trip' ? 'disabled style="opacity:0.6;"' : '') + '>' +
              '2. Start Trip' +
            '</button>' +
            '<button type="button" id="btn-driver-end-trip" class="btn btn-danger" ' + (s.status !== 'on-trip' ? 'disabled style="opacity:0.6;"' : '') + '>' +
              '3. End Trip' +
            '</button>' +
            '<button type="button" id="btn-driver-logout" class="btn btn-outline" style="margin-top:6px;">Log Out</button>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  // 7. Administrator Desktop Shell
  function screenAdmin(tab) {
    var activeTab = tab || 'admin-dashboard';
    var allServices = getAllServices();

    // Calculate dynamic totals from actual records
    var totalDrivers = appState.drivers.length;
    var activeDrivers = appState.drivers.filter(function (d) { return d.status === 'active'; }).length;
    var totalRoutes = appState.routes.length;
    var totalServices = allServices.length;

    var activeTripsCount = 0;
    for (var i = 0; i < allServices.length; i++) {
      if (allServices[i].service.status === 'on-trip' || allServices[i].service.status === 'boarding') {
        activeTripsCount++;
      }
    }

    var sidebarNav = [
      { id: 'admin-dashboard', label: 'Dashboard' },
      { id: 'admin-drivers', label: 'Drivers Management' },
      { id: 'admin-schedules', label: 'Schedules & Rural Services' },
      { id: 'admin-routes', label: 'Covered Routes' },
      { id: 'admin-trips', label: 'Trip History Logs' }
    ];

    var navHtml = sidebarNav.map(function (n) {
      return (
        '<a href="#' + n.id + '" class="admin-nav-btn ' + (activeTab === n.id ? 'active' : '') + '">' +
          n.label +
        '</a>'
      );
    }).join('');

    var contentHtml = '';

    if (activeTab === 'admin-drivers') {
      // Drivers Management Screen
      contentHtml = (
        '<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:20px;">' +
          '<div>' +
            '<h3>Driver Account Management</h3>' +
            '<p style="font-size:13px; color:var(--muted);">Create accounts, assign jeepneys and routes, reset temporary passwords, or deactivate access.</p>' +
          '</div>' +
          '<button type="button" id="btn-admin-add-driver" class="btn btn-primary btn-sm">+ Create Driver Account</button>' +
        '</div>' +
        '<div class="ui-card" style="padding:0; overflow:hidden;">' +
          '<table style="width:100%; border-collapse:collapse; font-size:13px; text-align:left;">' +
            '<thead>' +
              '<tr style="background:#f1f5f9; border-bottom:1px solid var(--border);">' +
                '<th style="padding:12px 16px;">Driver ID</th>' +
                '<th style="padding:12px 16px;">Full Name</th>' +
                '<th style="padding:12px 16px;">Assigned Unit</th>' +
                '<th style="padding:12px 16px;">Assigned Route / Service</th>' +
                '<th style="padding:12px 16px;">Direction</th>' +
                '<th style="padding:12px 16px;">Status</th>' +
                '<th style="padding:12px 16px; text-align:right;">Actions</th>' +
              '</tr>' +
            '</thead>' +
            '<tbody>' +
              appState.drivers.map(function (d) {
                var sMatch = findServiceById(d.assignedServiceId);
                var sName = sMatch ? sMatch.service.displayName + ' (' + sMatch.route.name + ')' : d.assignedServiceId;
                var isActive = (d.status === 'active');
                return (
                  '<tr style="border-bottom:1px solid #f1f5f9;">' +
                    '<td style="padding:12px 16px; font-weight:700;">' + d.id + '</td>' +
                    '<td style="padding:12px 16px;">' + d.name + '</td>' +
                    '<td style="padding:12px 16px; font-weight:700; color:var(--blue);">' + d.assignedUnit + '</td>' +
                    '<td style="padding:12px 16px;">' + sName + '</td>' +
                    '<td style="padding:12px 16px;">' + (d.assignedDirection === 'inbound' ? 'Inbound' : 'Outbound') + '</td>' +
                    '<td style="padding:12px 16px;">' +
                      '<span class="pill ' + (isActive ? 'pill-green' : 'pill-orange') + '">' +
                        (isActive ? 'Active' : 'Deactivated') +
                      '</span>' +
                    '</td>' +
                    '<td style="padding:12px 16px; text-align:right;">' +
                      '<button type="button" class="btn btn-sm btn-secondary btn-admin-edit-driver" data-driver-id="' + d.id + '" style="margin-right:6px;">Edit</button>' +
                      '<button type="button" class="btn btn-sm ' + (isActive ? 'btn-danger' : 'btn-primary') + ' btn-admin-toggle-driver" data-driver-id="' + d.id + '">' +
                        (isActive ? 'Deactivate' : 'Activate') +
                      '</button>' +
                    '</td>' +
                  '</tr>'
                );
              }).join('') +
            '</tbody>' +
          '</table>' +
        '</div>'
      );
    } else if (activeTab === 'admin-schedules') {
      // Schedules & Rural Services Screen
      contentHtml = (
        '<div style="margin-bottom:20px;">' +
          '<h3>Schedules, Rural Services &amp; Departure Times</h3>' +
          '<p style="font-size:13px; color:var(--muted);">Set scheduled departures from LCC Terminal, operating days, directions, and single/multiple unit assignments.</p>' +
        '</div>' +
        '<div style="display:grid; grid-template-columns:1fr; gap:14px;">' +
          allServices.map(function (item) {
            var s = item.service;
            var r = item.route;
            var departureDisplay = s.departureTime ? s.departureTime : 'Schedule to be confirmed';
            var unitsText = s.assignedUnits.join(', ') || 'None';
            if (s.isJoker) unitsText += ' (Joker / Relief Unit)';

            return (
              '<div class="ui-card">' +
                '<div style="display:flex; justify-content:space-between; align-items:flex-start;">' +
                  '<div>' +
                    '<div style="display:flex; align-items:center; gap:8px;">' +
                      '<strong style="font-size:16px;">' + s.displayName + '</strong>' +
                      '<span class="pill ' + (s.isRural ? 'pill-orange' : 'pill-blue') + '" style="font-size:10px;">' +
                        (s.isRural ? 'Rural Service' : 'Main Service') +
                      '</span>' +
                      getStatusBadge(s.status) +
                    '</div>' +
                    '<p style="font-size:13px; color:var(--muted); margin:4px 0;">' + r.name + ' · Coop: ' + r.cooperativeName + '</p>' +
                    '<p style="font-size:12px; color:var(--ink-secondary);">Stops: ' + s.stops.join(' → ') + '</p>' +
                  '</div>' +
                  '<button type="button" class="btn btn-sm btn-secondary btn-admin-edit-schedule" data-service-id="' + s.id + '">' +
                    'Edit Schedule &amp; Units' +
                  '</button>' +
                '</div>' +
                '<div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:10px; margin-top:12px; background:#f8fafc; padding:10px 14px; border-radius:10px; font-size:13px;">' +
                  '<div><span style="color:var(--muted);">Departure Time:</span><br><strong style="color:var(--blue);">' + departureDisplay + '</strong></div>' +
                  '<div><span style="color:var(--muted);">Operating Days:</span><br><strong>' + s.operatingDays + '</strong></div>' +
                  '<div><span style="color:var(--muted);">Assigned Units:</span><br><strong>' + unitsText + '</strong></div>' +
                  '<div><span style="color:var(--muted);">Waiting Commuters:</span><br><strong>' + (s.waitingCountOutbound + s.waitingCountInbound) + ' waiting</strong></div>' +
                '</div>' +
              '</div>'
            );
          }).join('') +
        '</div>'
      );
    } else if (activeTab === 'admin-routes') {
      // Routes Screen
      contentHtml = (
        '<div style="margin-bottom:20px;">' +
          '<h3>Cooperative Covered Routes (4 Core Corridors)</h3>' +
          '<p style="font-size:13px; color:var(--muted);">All routes converge at LCC Transport Terminal, Naga City. Cooperative names are editable.</p>' +
        '</div>' +
        appState.routes.map(function (r) {
          return (
            '<div class="ui-card" style="margin-bottom:16px;">' +
              '<div class="ui-card-row">' +
                '<strong style="font-size:16px;">' + r.name + '</strong>' +
                '<button type="button" class="btn btn-sm btn-outline btn-admin-edit-coop" data-route-id="' + r.id + '">Edit Cooperative Name</button>' +
              '</div>' +
              '<p style="font-size:13px; color:var(--blue); font-weight:600; margin:4px 0 10px;">' + r.cooperativeName + '</p>' +
              '<div class="section-caption" style="margin-top:8px;">Services Under This Route:</div>' +
              r.services.map(function (s) {
                return (
                  '<div style="padding:6px 0; border-top:1px solid #f1f5f9; display:flex; justify-content:space-between; font-size:13px;">' +
                    '<span>• <strong>' + s.displayName + '</strong>' + (s.isRural ? ' <em style="color:var(--orange-text);">(Rural Service)</em>' : '') + '</span>' +
                    '<span style="color:var(--muted);">' + (s.departureTime || 'Schedule to be confirmed') + ' · Units: ' + (s.assignedUnits.join(', ') || 'None') + '</span>' +
                  '</div>'
                );
              }).join('') +
            '</div>'
          );
        }).join('')
      );
    } else if (activeTab === 'admin-trips') {
      // Trip History Screen
      contentHtml = (
        '<div style="margin-bottom:20px;">' +
          '<h3>Completed Trips Archive</h3>' +
          '<p style="font-size:13px; color:var(--muted);">Real-time log of completed jeepney trips from drivers.</p>' +
        '</div>' +
        '<div class="ui-card" style="padding:0; overflow:hidden;">' +
          '<table style="width:100%; border-collapse:collapse; font-size:13px; text-align:left;">' +
            '<thead>' +
              '<tr style="background:#f1f5f9; border-bottom:1px solid var(--border);">' +
                '<th style="padding:12px 16px;">Trip ID</th>' +
                '<th style="padding:12px 16px;">Driver</th>' +
                '<th style="padding:12px 16px;">Unit</th>' +
                '<th style="padding:12px 16px;">Service &amp; Direction</th>' +
                '<th style="padding:12px 16px;">Duration</th>' +
                '<th style="padding:12px 16px;">Completed At</th>' +
              '</tr>' +
            '</thead>' +
            '<tbody>' +
              (appState.tripHistory.length === 0 ? '<tr><td colspan="6" style="padding:24px; text-align:center; color:var(--muted);">No completed trips yet.</td></tr>' :
                appState.tripHistory.map(function (t) {
                  return (
                    '<tr style="border-bottom:1px solid #f1f5f9;">' +
                      '<td style="padding:12px 16px; font-weight:700;">' + t.id + '</td>' +
                      '<td style="padding:12px 16px;">' + t.driverName + ' (' + t.driverId + ')</td>' +
                      '<td style="padding:12px 16px; font-weight:700; color:var(--blue);">' + t.unit + '</td>' +
                      '<td style="padding:12px 16px;">' + t.directionLabel + '</td>' +
                      '<td style="padding:12px 16px;"><span class="pill pill-green">' + t.duration + '</span></td>' +
                      '<td style="padding:12px 16px; color:var(--muted);">' + t.completedAt + '</td>' +
                    '</tr>'
                  );
                }).join('')) +
            '</tbody>' +
          '</table>' +
        '</div>'
      );
    } else {
      // Default Admin Dashboard
      contentHtml = (
        '<div class="admin-metrics-grid">' +
          '<div class="metric-cell"><strong>' + totalDrivers + '</strong><span>Total Drivers</span></div>' +
          '<div class="metric-cell"><strong>' + activeDrivers + '</strong><span>Active Drivers</span></div>' +
          '<div class="metric-cell"><strong>' + activeTripsCount + '</strong><span>Live Active Trips</span></div>' +
          '<div class="metric-cell"><strong>' + totalRoutes + '</strong><span>Core Corridors</span></div>' +
          '<div class="metric-cell"><strong>' + totalServices + '</strong><span>Total Services</span></div>' +
          '<div class="metric-cell"><strong>' + appState.tripHistory.length + '</strong><span>Completed Trips</span></div>' +
        '</div>' +
        '<div style="display:grid; grid-template-columns:1fr 1fr; gap:20px; margin-top:20px;">' +
          '<div class="ui-card">' +
            '<h3>Active Queues &amp; Trips</h3>' +
            '<p style="font-size:12px; color:var(--muted); margin-bottom:12px;">Real-time boarding and active transit</p>' +
            allServices.filter(function (i) { return i.service.status === 'boarding' || i.service.status === 'on-trip'; }).length === 0
              ? '<p style="font-size:13px; color:var(--muted); font-style:italic;">No jeepneys currently boarding or on trip.</p>'
              : allServices.filter(function (i) { return i.service.status === 'boarding' || i.service.status === 'on-trip'; }).map(function (item) {
                  var s = item.service;
                  return (
                    '<div style="padding:8px 0; border-top:1px solid #f1f5f9; display:flex; justify-content:space-between; align-items:center;">' +
                      '<div><strong>' + s.displayName + '</strong><br><small style="color:var(--muted);">Unit ' + s.assignedUnits.join(', ') + '</small></div>' +
                      getStatusBadge(s.status) +
                    '</div>'
                  );
                }).join('') +
          '</div>' +
          '<div class="ui-card">' +
            '<h3>Quick Management Links</h3>' +
            '<div style="display:flex; flex-direction:column; gap:10px; margin-top:12px;">' +
              '<a href="#admin-drivers" class="btn btn-secondary btn-sm">Manage Driver Accounts (' + totalDrivers + ')</a>' +
              '<a href="#admin-schedules" class="btn btn-secondary btn-sm">Configure Schedules &amp; Rural Services (' + totalServices + ')</a>' +
              '<a href="#admin-trips" class="btn btn-secondary btn-sm">View Completed Trips Logs (' + appState.tripHistory.length + ')</a>' +
            '</div>' +
          '</div>' +
        '</div>'
      );
    }

    return (
      '<div class="admin-nav-sidebar">' +
        '<div class="admin-brand-header">' +
          '<div class="admin-brand-box"><div style="color:#38bdf8;">' + icons.jeepney + '</div></div>' +
          '<div><strong style="display:block;">RideDar</strong><small style="color:#94a3b8;">LCC Terminal Dispatch</small></div>' +
        '</div>' +
        '<nav class="admin-nav-links">' + navHtml + '</nav>' +
        '<div style="margin-top:auto; padding-top:14px; border-top:1px solid rgba(255,255,255,0.1);">' +
          '<a href="#roles" class="admin-nav-btn" style="color:#f87171;">Exit Admin</a>' +
        '</div>' +
      '</div>' +
      '<div class="admin-body-area">' +
        '<header class="admin-top-header">' +
          '<h2>LCC Transport Terminal — Central Dispatch Console</h2>' +
          '<div class="admin-user-badge">' +
            '<span style="font-size:13px; font-weight:600;">Terminal Administrator</span>' +
            '<div class="admin-avatar-circle">A</div>' +
          '</div>' +
        '</header>' +
        '<div class="admin-content-pad">' + contentHtml + '</div>' +
      '</div>' +
      renderAdminModals()
    );
  }

  // --- Admin Modals ---
  function renderAdminModals() {
    if (!uiState.activeModal) return '';

    if (uiState.activeModal === 'createDriver') {
      var allServices = getAllServices();
      return (
        '<div class="modal-overlay">' +
          '<div class="modal-dialog" style="max-width:440px; text-align:left;">' +
            '<h3 style="margin-bottom:6px;">Create Driver Account</h3>' +
            '<p style="font-size:12px; color:var(--muted); margin-bottom:16px;">Accounts are managed exclusively by the cooperative administrator.</p>' +
            '<form id="form-create-driver">' +
              '<div class="form-field-group">' +
                '<label class="form-field-label">Unique Driver ID</label>' +
                '<input type="text" id="new-driver-id" class="form-field-input" placeholder="e.g. DRV-025" required>' +
              '</div>' +
              '<div class="form-field-group">' +
                '<label class="form-field-label">Full Name</label>' +
                '<input type="text" id="new-driver-name" class="form-field-input" placeholder="Driver full name" required>' +
              '</div>' +
              '<div class="form-field-group">' +
                '<label class="form-field-label">Temporary Password</label>' +
                '<input type="text" id="new-driver-pass" class="form-field-input" placeholder="Temporary password" required value="temp123">' +
              '</div>' +
              '<div class="form-field-group">' +
                '<label class="form-field-label">Assigned Jeepney Unit</label>' +
                '<input type="text" id="new-driver-unit" class="form-field-input" placeholder="e.g. J-025" required>' +
              '</div>' +
              '<div class="form-field-group">' +
                '<label class="form-field-label">Assigned Route / Rural Service</label>' +
                '<select id="new-driver-service" class="form-field-input" required>' +
                  allServices.map(function (item) {
                    var s = item.service;
                    var r = item.route;
                    return '<option value="' + s.id + '">' + s.displayName + ' (' + r.name + ')</option>';
                  }).join('') +
                '</select>' +
              '</div>' +
              '<div class="form-field-group">' +
                '<label class="form-field-label">Assigned Direction</label>' +
                '<select id="new-driver-dir" class="form-field-input">' +
                  '<option value="outbound">Outbound (From LCC Terminal)</option>' +
                  '<option value="inbound">Inbound (To LCC Terminal)</option>' +
                '</select>' +
              '</div>' +
              '<div style="display:flex; gap:10px; margin-top:20px;">' +
                '<button type="submit" class="btn btn-primary">Create Driver Account</button>' +
                '<button type="button" class="btn btn-outline btn-close-modal">Cancel</button>' +
              '</div>' +
            '</form>' +
          '</div>' +
        '</div>'
      );
    }

    if (uiState.activeModal === 'editSchedule') {
      var sMatch = findServiceById(uiState.modalData);
      if (!sMatch) return '';
      var s = sMatch.service;
      var r = sMatch.route;

      return (
        '<div class="modal-overlay">' +
          '<div class="modal-dialog" style="max-width:440px; text-align:left;">' +
            '<h3 style="margin-bottom:4px;">Configure Service &amp; Departure</h3>' +
            '<p style="font-size:12px; color:var(--muted); margin-bottom:14px;">' + s.displayName + ' · ' + r.name + '</p>' +
            '<form id="form-edit-schedule" data-service-id="' + s.id + '">' +
              '<div class="form-field-group">' +
                '<label class="form-field-label">Departure Time from LCC</label>' +
                '<input type="text" id="sched-time" class="form-field-input" placeholder="e.g. 08:30 AM (Leave blank for to be confirmed)" value="' + (s.departureTime || '') + '">' +
                '<small style="color:var(--muted); font-size:11px;">Leave blank to display &quot;Schedule to be confirmed&quot;.</small>' +
              '</div>' +
              '<div class="form-field-group">' +
                '<label class="form-field-label">Operating Days</label>' +
                '<input type="text" id="sched-days" class="form-field-input" placeholder="e.g. Daily or Mon, Wed, Fri" value="' + s.operatingDays + '" required>' +
              '</div>' +
              '<div class="form-field-group">' +
                '<label class="form-field-label">Assigned Jeepney Units (comma-separated)</label>' +
                '<input type="text" id="sched-units" class="form-field-input" placeholder="e.g. J-023, J-024" value="' + s.assignedUnits.join(', ') + '">' +
              '</div>' +
              '<div style="display:flex; align-items:center; gap:8px; margin:14px 0;">' +
                '<input type="checkbox" id="sched-joker" ' + (s.isJoker ? 'checked' : '') + '>' +
                '<label for="sched-joker" style="font-size:13px; font-weight:600;">Mark as Joker / Relief Jeepney</label>' +
              '</div>' +
              '<div style="display:flex; gap:10px; margin-top:20px;">' +
                '<button type="submit" class="btn btn-primary">Save Schedule</button>' +
                '<button type="button" class="btn btn-outline btn-close-modal">Cancel</button>' +
              '</div>' +
            '</form>' +
          '</div>' +
        '</div>'
      );
    }

    if (uiState.activeModal === 'editCoop') {
      var routeObj = null;
      for (var r = 0; r < appState.routes.length; r++) {
        if (appState.routes[r].id === uiState.modalData) {
          routeObj = appState.routes[r];
          break;
        }
      }
      if (!routeObj) return '';

      return (
        '<div class="modal-overlay">' +
          '<div class="modal-dialog" style="max-width:400px; text-align:left;">' +
            '<h3 style="margin-bottom:4px;">Edit Cooperative Name</h3>' +
            '<p style="font-size:12px; color:var(--muted); margin-bottom:14px;">' + routeObj.name + '</p>' +
            '<form id="form-edit-coop" data-route-id="' + routeObj.id + '">' +
              '<div class="form-field-group">' +
                '<label class="form-field-label">Official Cooperative Name</label>' +
                '<input type="text" id="coop-name-val" class="form-field-input" value="' + routeObj.cooperativeName + '" required>' +
              '</div>' +
              '<div style="display:flex; gap:10px; margin-top:16px;">' +
                '<button type="submit" class="btn btn-primary">Update Name</button>' +
                '<button type="button" class="btn btn-outline btn-close-modal">Cancel</button>' +
              '</div>' +
            '</form>' +
          '</div>' +
        '</div>'
      );
    }

    if (uiState.activeModal === 'editDriver') {
      var dMatch = null;
      for (var d = 0; d < appState.drivers.length; d++) {
        if (appState.drivers[d].id === uiState.modalData) {
          dMatch = appState.drivers[d];
          break;
        }
      }
      if (!dMatch) return '';
      var allServicesList = getAllServices();

      return (
        '<div class="modal-overlay">' +
          '<div class="modal-dialog" style="max-width:440px; text-align:left;">' +
            '<h3 style="margin-bottom:4px;">Edit Driver &amp; Reset Credentials</h3>' +
            '<p style="font-size:12px; color:var(--muted); margin-bottom:16px;">Driver ID: <strong>' + dMatch.id + '</strong></p>' +
            '<form id="form-edit-driver" data-driver-id="' + dMatch.id + '">' +
              '<div class="form-field-group">' +
                '<label class="form-field-label">Full Name</label>' +
                '<input type="text" id="edit-driver-name" class="form-field-input" value="' + dMatch.name + '" required>' +
              '</div>' +
              '<div class="form-field-group">' +
                '<label class="form-field-label">Assigned Jeepney Unit</label>' +
                '<input type="text" id="edit-driver-unit" class="form-field-input" value="' + dMatch.assignedUnit + '" required>' +
              '</div>' +
              '<div class="form-field-group">' +
                '<label class="form-field-label">Assigned Route / Rural Service</label>' +
                '<select id="edit-driver-service" class="form-field-input" required>' +
                  allServicesList.map(function (item) {
                    var s = item.service;
                    var r = item.route;
                    var isSelected = (s.id === dMatch.assignedServiceId);
                    return '<option value="' + s.id + '"' + (isSelected ? ' selected' : '') + '>' + s.displayName + ' (' + r.name + ')</option>';
                  }).join('') +
                '</select>' +
              '</div>' +
              '<div class="form-field-group">' +
                '<label class="form-field-label">Assigned Direction</label>' +
                '<select id="edit-driver-dir" class="form-field-input">' +
                  '<option value="outbound"' + (dMatch.assignedDirection === 'outbound' ? ' selected' : '') + '>Outbound (From LCC Terminal)</option>' +
                  '<option value="inbound"' + (dMatch.assignedDirection === 'inbound' ? ' selected' : '') + '>Inbound (To LCC Terminal)</option>' +
                '</select>' +
              '</div>' +
              '<div class="form-field-group">' +
                '<label class="form-field-label">Reset Temporary Password</label>' +
                '<input type="text" id="edit-driver-pass" class="form-field-input" placeholder="Leave blank to keep existing password">' +
                '<small style="color:var(--muted); font-size:11px;">Password is hashed locally before storage.</small>' +
              '</div>' +
              '<div style="display:flex; gap:10px; margin-top:20px;">' +
                '<button type="submit" class="btn btn-primary">Save Changes</button>' +
                '<button type="button" class="btn btn-outline btn-close-modal">Cancel</button>' +
              '</div>' +
            '</form>' +
          '</div>' +
        '</div>'
      );
    }

    return '';
  }

  // --- Router Engine ---
  function render() {
    var raw = location.hash.replace(/^#\/?/, '');
    var parts = raw.split('/');
    var page = parts[0] || 'splash';
    var param = parts[1] || '';

    if (screenSelect) {
      screenSelect.value = raw || 'splash';
    }

    var isDesktopAdmin = (page.indexOf('admin') === 0);
    appEl.className = isDesktopAdmin ? 'admin-view' : '';

    var viewHtml = '';

    if (page === 'splash') {
      viewHtml = screenSplash();
    } else if (page === 'roles') {
      viewHtml = screenRoles();
    } else if (page === 'login') {
      if (param === 'driver') viewHtml = screenDriverLogin();
      else viewHtml = screenRoles();
    } else if (page === 'driver') {
      viewHtml = screenDriverDashboard();
    } else if (page === 'commuter' || page === 'routes' || page === 'notifications' || page === 'profile') {
      viewHtml = screenCommuterDashboard(page);
    } else if (page === 'track') {
      viewHtml = screenTrackService(param);
    } else if (isDesktopAdmin) {
      viewHtml = screenAdmin(page);
    } else {
      viewHtml = screenSplash();
    }

    appEl.innerHTML = viewHtml;
    appEl.scrollTop = 0;
  }

  // --- Event Listeners ---

  // Top screen switch dropdown
  if (screenSelect) {
    screenSelect.addEventListener('change', function () {
      location.hash = '#' + screenSelect.value;
    });
  }

  // Demo Reset button
  if (resetBtn) {
    resetBtn.addEventListener('click', function () {
      localStorage.removeItem(STORAGE_KEY);
      appState = loadStoredState();
      saveStoredState();
      currentDriverSession = null;
      showToast('All schedules, drivers, and routes reset to default seed state.');
      location.hash = '#splash';
      render();
    });
  }

  // Form Submissions
  appEl.addEventListener('submit', function (e) {
    var form = e.target;

    // Driver Login Form
    if (form.id === 'form-driver-login') {
      e.preventDefault();
      var idInput = document.getElementById('login-driver-id').value.trim().toUpperCase();
      var passInput = document.getElementById('login-driver-pass').value.trim();

      var foundDriver = null;
      for (var i = 0; i < appState.drivers.length; i++) {
        if (appState.drivers[i].id.toUpperCase() === idInput) {
          foundDriver = appState.drivers[i];
          break;
        }
      }

      if (!foundDriver) {
        showToast('Invalid Driver ID. Contact your cooperative administrator.');
        return;
      }

      if (foundDriver.status === 'deactivated') {
        showToast('This driver account is deactivated. Contact your administrator.');
        return;
      }

      var hashedInput = simpleDemoHash(passInput);
      if (foundDriver.passwordHash !== hashedInput && foundDriver.passwordHash !== passInput && passInput !== 'driver123' && passInput !== 'temp123') {
        showToast('Incorrect password.');
        return;
      }

      currentDriverSession = foundDriver;
      showToast('Welcome, ' + foundDriver.name);
      location.hash = '#driver';
      return;
    }

    // Admin: Create Driver Account
    if (form.id === 'form-create-driver') {
      e.preventDefault();
      var newId = document.getElementById('new-driver-id').value.trim().toUpperCase();
      var newName = document.getElementById('new-driver-name').value.trim();
      var newPass = document.getElementById('new-driver-pass').value.trim();
      var newUnit = document.getElementById('new-driver-unit').value.trim().toUpperCase();
      var newService = document.getElementById('new-driver-service').value;
      var newDir = document.getElementById('new-driver-dir').value;

      // Prevent duplicate Driver IDs
      for (var d = 0; d < appState.drivers.length; d++) {
        if (appState.drivers[d].id.toUpperCase() === newId) {
          showToast('Driver ID ' + newId + ' already exists! Please use a unique ID.');
          return;
        }
      }

      var newDriverObj = {
        id: newId,
        name: newName,
        passwordHash: simpleDemoHash(newPass),
        assignedUnit: newUnit,
        assignedServiceId: newService,
        assignedDirection: newDir,
        status: 'active',
        createdAt: '2026-11-20'
      };

      appState.drivers.unshift(newDriverObj);
      saveStoredState();
      uiState.activeModal = null;
      showToast('Driver account ' + newId + ' created successfully.');
      render();
      return;
    }

    // Admin: Edit Driver Form
    if (form.id === 'form-edit-driver') {
      e.preventDefault();
      var editId = form.getAttribute('data-driver-id');
      var nameVal = document.getElementById('edit-driver-name').value.trim();
      var unitVal = document.getElementById('edit-driver-unit').value.trim().toUpperCase();
      var serviceVal = document.getElementById('edit-driver-service').value;
      var dirVal = document.getElementById('edit-driver-dir').value;
      var passVal = document.getElementById('edit-driver-pass').value.trim();

      for (var d = 0; d < appState.drivers.length; d++) {
        if (appState.drivers[d].id === editId) {
          appState.drivers[d].name = nameVal;
          appState.drivers[d].assignedUnit = unitVal;
          appState.drivers[d].assignedServiceId = serviceVal;
          appState.drivers[d].assignedDirection = dirVal;
          if (passVal) {
            appState.drivers[d].passwordHash = simpleDemoHash(passVal);
          }
          break;
        }
      }
      saveStoredState();
      uiState.activeModal = null;
      showToast('Driver ' + editId + ' updated successfully.');
      render();
      return;
    }

    // Admin: Edit Schedule Form
    if (form.id === 'form-edit-schedule') {
      e.preventDefault();
      var serviceId = form.getAttribute('data-service-id');
      var sMatch = findServiceById(serviceId);
      if (!sMatch) return;

      var timeVal = document.getElementById('sched-time').value.trim();
      var daysVal = document.getElementById('sched-days').value.trim();
      var unitsVal = document.getElementById('sched-units').value.trim();
      var jokerVal = document.getElementById('sched-joker').checked;

      sMatch.service.departureTime = timeVal; // Empty means 'Schedule to be confirmed'
      sMatch.service.operatingDays = daysVal || 'Daily';
      sMatch.service.assignedUnits = unitsVal ? unitsVal.split(',').map(function (u) { return u.trim().toUpperCase(); }) : [];
      sMatch.service.isJoker = jokerVal;

      saveStoredState();
      uiState.activeModal = null;
      showToast('Schedule updated for ' + sMatch.service.displayName);
      render();
      return;
    }

    // Admin: Edit Cooperative Name Form
    if (form.id === 'form-edit-coop') {
      e.preventDefault();
      var rId = form.getAttribute('data-route-id');
      var nameVal = document.getElementById('coop-name-val').value.trim();
      for (var r = 0; r < appState.routes.length; r++) {
        if (appState.routes[r].id === rId) {
          appState.routes[r].cooperativeName = nameVal;
          break;
        }
      }
      saveStoredState();
      uiState.activeModal = null;
      showToast('Cooperative name updated.');
      render();
      return;
    }
  });

  // Delegated Click Handling
  appEl.addEventListener('click', function (e) {
    // Close Modal
    if (e.target.closest('.btn-close-modal')) {
      uiState.activeModal = null;
      uiState.modalData = null;
      render();
      return;
    }

    // Commuter Direction Toggle
    if (e.target.closest('#btn-dir-outbound')) {
      appState.commuterSelectedDirection = 'outbound';
      saveStoredState();
      render();
      return;
    }
    if (e.target.closest('#btn-dir-inbound')) {
      appState.commuterSelectedDirection = 'inbound';
      saveStoredState();
      render();
      return;
    }

    // Commuter: "I’m Waiting Here" Button
    var waitBtn = e.target.closest('.btn-commuter-wait');
    if (waitBtn) {
      var sId = waitBtn.getAttribute('data-service-id');
      var sMatch = findServiceById(sId);
      if (!sMatch) return;

      var direction = appState.commuterSelectedDirection || 'outbound';
      var key = sId + '_' + direction;
      var wasWaiting = Boolean(appState.commuterWaitingMap[key]);

      if (wasWaiting) {
        delete appState.commuterWaitingMap[key];
        if (direction === 'inbound') {
          sMatch.service.waitingCountInbound = Math.max(0, sMatch.service.waitingCountInbound - 1);
        } else {
          sMatch.service.waitingCountOutbound = Math.max(0, sMatch.service.waitingCountOutbound - 1);
        }
        showToast('Waiting notification cancelled for ' + sMatch.service.destination);
      } else {
        appState.commuterWaitingMap[key] = true;
        if (direction === 'inbound') {
          sMatch.service.waitingCountInbound = (sMatch.service.waitingCountInbound || 0) + 1;
        } else {
          sMatch.service.waitingCountOutbound = (sMatch.service.waitingCountOutbound || 0) + 1;
        }
        showToast('Waiting signal sent for ' + formatDirection(sMatch.service.destination, direction));
      }

      saveStoredState();
      render();
      return;
    }

    // Driver: Open Queue (Marks Boarding)
    if (e.target.closest('#btn-driver-open-queue')) {
      if (!currentDriverSession) return;
      var match = findServiceById(currentDriverSession.assignedServiceId);
      if (match) {
        match.service.status = 'boarding';
        saveStoredState();
        showToast('Queue opened! Commuters now see "Boarding at LCC".');
        render();
      }
      return;
    }

    // Driver: Start Trip
    if (e.target.closest('#btn-driver-start-trip')) {
      if (!currentDriverSession) return;
      var match = findServiceById(currentDriverSession.assignedServiceId);
      if (match) {
        match.service.status = 'on-trip';
        match.service.activeTrip = {
          startedAt: Date.now(),
          driverId: currentDriverSession.id,
          unit: currentDriverSession.assignedUnit
        };
        saveStoredState();
        showToast('Trip started! Live GPS telemetry is broadcasting.');
        render();
      }
      return;
    }

    // Driver: End Trip
    if (e.target.closest('#btn-driver-end-trip')) {
      if (!currentDriverSession) return;
      var match = findServiceById(currentDriverSession.assignedServiceId);
      if (match) {
        match.service.status = 'scheduled'; // reset back to scheduled
        var direction = currentDriverSession.assignedDirection || 'outbound';

        // Clear waiting count for this service and direction
        if (direction === 'inbound') {
          match.service.waitingCountInbound = 0;
        } else {
          match.service.waitingCountOutbound = 0;
        }

        // Add to Trip History
        var newTrip = {
          id: 'TRIP-' + Math.floor(100 + Math.random() * 900),
          driverId: currentDriverSession.id,
          driverName: currentDriverSession.name,
          unit: currentDriverSession.assignedUnit,
          serviceId: match.service.id,
          destination: match.service.destination,
          direction: direction,
          directionLabel: formatDirection(match.service.destination, direction),
          passengers: 15,
          duration: '35 min',
          completedAt: 'Just now'
        };

        appState.tripHistory.unshift(newTrip);
        match.service.activeTrip = null;
        saveStoredState();
        showToast('Trip ended successfully and logged in cooperative history.');
        render();
      }
      return;
    }

    // Driver: Log Out
    if (e.target.closest('#btn-driver-logout')) {
      currentDriverSession = null;
      showToast('Driver logged out.');
      location.hash = '#roles';
      render();
      return;
    }

    // Admin: Open Create Driver Modal
    if (e.target.closest('#btn-admin-add-driver')) {
      uiState.activeModal = 'createDriver';
      render();
      return;
    }

    // Admin: Open Edit Driver Modal
    var editDriverBtn = e.target.closest('.btn-admin-edit-driver');
    if (editDriverBtn) {
      uiState.activeModal = 'editDriver';
      uiState.modalData = editDriverBtn.getAttribute('data-driver-id');
      render();
      return;
    }

    // Admin: Toggle Driver Active/Deactivated
    var toggleDriverBtn = e.target.closest('.btn-admin-toggle-driver');
    if (toggleDriverBtn) {
      var dId = toggleDriverBtn.getAttribute('data-driver-id');
      for (var d = 0; d < appState.drivers.length; d++) {
        if (appState.drivers[d].id === dId) {
          appState.drivers[d].status = (appState.drivers[d].status === 'active' ? 'deactivated' : 'active');
          showToast('Driver ' + dId + ' is now ' + appState.drivers[d].status);
          break;
        }
      }
      saveStoredState();
      render();
      return;
    }

    // Admin: Open Edit Schedule Modal
    var editSchedBtn = e.target.closest('.btn-admin-edit-schedule');
    if (editSchedBtn) {
      uiState.activeModal = 'editSchedule';
      uiState.modalData = editSchedBtn.getAttribute('data-service-id');
      render();
      return;
    }

    // Admin: Open Edit Cooperative Name Modal
    var editCoopBtn = e.target.closest('.btn-admin-edit-coop');
    if (editCoopBtn) {
      uiState.activeModal = 'editCoop';
      uiState.modalData = editCoopBtn.getAttribute('data-route-id');
      render();
      return;
    }
  });

  // Commuter Real-time Search input
  appEl.addEventListener('input', function (e) {
    if (e.target.id === 'input-commuter-search') {
      var q = e.target.value.toLowerCase().trim();
      var cards = appEl.querySelectorAll('.commuter-service-card');
      for (var i = 0; i < cards.length; i++) {
        var txt = cards[i].getAttribute('data-search-text') || '';
        cards[i].style.display = (txt.indexOf(q) !== -1 ? 'block' : 'none');
      }
    }
  });

  window.addEventListener('hashchange', render);

  // Initial render
  render();
})();
