import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import {
  clearSession,
  fetchMe,
  getSessionEpoch,
  getStoredToken,
  getStoredUser,
  isSessionExpiredError,
  saveSession,
  setUnauthorizedHandler,
  updateStoredUser
} from '../lib/api'
import type { LoginResult, UserDTO } from '../lib/types'

interface AuthContextValue {
  token: string
  user: UserDTO | null
  refreshing: boolean
  applyLoginResult: (result: LoginResult) => void
  setUser: (user: UserDTO) => void
  refreshMe: () => Promise<UserDTO | null>
  logout: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string>(() => getStoredToken())
  const [user, setUserState] = useState<UserDTO | null>(() => getStoredUser())
  const [refreshing, setRefreshing] = useState(false)
  const refreshSeq = useRef(0)

  const logout = useCallback(() => {
    refreshSeq.current++
    clearSession()
    setToken('')
    setUserState(null)
    setRefreshing(false)
  }, [])

  useEffect(() => {
    setUnauthorizedHandler(() => logout())
    return () => setUnauthorizedHandler(null)
  }, [logout])

  const applyLoginResult = useCallback((result: LoginResult) => {
    refreshSeq.current++
    saveSession(result.token, result.user)
    setToken(result.token)
    setUserState(result.user)
    setRefreshing(false)
  }, [])

  const setUser = useCallback((nextUser: UserDTO) => {
    updateStoredUser(nextUser)
    setUserState(nextUser)
  }, [])

  const refreshMe = useCallback(async () => {
    if (!getStoredToken()) return null
    const seq = ++refreshSeq.current
    const epoch = getSessionEpoch()
    setRefreshing(true)
    try {
      const latest = await fetchMe()
      if (seq !== refreshSeq.current || epoch !== getSessionEpoch()) return null
      updateStoredUser(latest)
      setUserState(latest)
      return latest
    } catch (err) {
      if (seq !== refreshSeq.current || epoch !== getSessionEpoch()) return null
      if (isSessionExpiredError(err)) {
        logout()
        return null
      }
      throw err
    } finally {
      if (seq === refreshSeq.current && epoch === getSessionEpoch()) {
        setRefreshing(false)
      }
    }
  }, [logout])

  useEffect(() => {
    if (token) {
      void refreshMe().catch(() => {
        // Keep cached user if transient network error occurs on boot
      })
    }
  }, [token, refreshMe])

  return (
    <AuthContext.Provider value={{ token, user, refreshing, applyLoginResult, setUser, refreshMe, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
