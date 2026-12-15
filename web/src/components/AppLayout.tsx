import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { displayNameForUser } from '../lib/format'

const NAV_ITEMS = [
  { to: '/', label: '首页', end: true },
  { to: '/shop', label: '积分商店', end: false },
  { to: '/orders', label: '我的兑换', end: false },
  { to: '/ledgers', label: '积分明细', end: false },
  { to: '/profile', label: '我的', end: false }
]

export function AppLayout() {
  const { user } = useAuth()

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <NavLink to="/" className="brand-link">
            <span className="brand-badge">D</span>
            <span>DIO POINTS</span>
          </NavLink>

          <nav className="desktop-nav" aria-label="主导航">
            {NAV_ITEMS.map(item => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => (isActive ? 'active' : '')}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="topbar-right">
            <span className="points-pill tabular">{user ? `${user.points_balance} PTS` : '0 PTS'}</span>
            <NavLink to="/profile" className="btn btn-ghost btn-sm">
              {displayNameForUser(user)}
            </NavLink>
          </div>
        </div>
      </header>

      <main className="main-container">
        <Outlet />
      </main>

      <nav className="bottom-nav" aria-label="移动端导航">
        {NAV_ITEMS.map(item => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => (isActive ? 'active' : '')}
          >
            <span className="bottom-nav-dot" />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
