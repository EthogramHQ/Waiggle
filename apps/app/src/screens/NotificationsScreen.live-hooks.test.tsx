// L'Activité ouverte en temps réel, avec les vrais hooks (R21, retour de Louis du 28/11/2026 : sur
// téléphone, une seconde réponse arrivée pendant la lecture n'a montré aucun bouton). Le test de
// `NotificationsScreen.live.test.tsx` simule les hooks ; celui-ci garde le vrai enchaînement : la
// page lue, « vu » qui remet la cloche à zéro, le signal `me:notifications` qui la fait relire,
// puis le bouton. Seul le client de l'API est simulé, avec ce que le serveur rendrait.
import { act, fireEvent, screen } from '@testing-library/react-native'
import { request, requestWithoutBody } from '../api/client'
import { useEmailPreferences } from '../email/api'
import { repliesNowPreferences } from '../testing/email'
import { liveSignal } from '../testing/live'
import {
  commentNotification,
  notificationPageOf,
  notificationsAsOf,
  replyNotification,
} from '../testing/notifications'
import { mockSession, renderWithProviders } from '../testing/render'
import { fr } from '../testing/text'
import { NotificationsScreen } from './NotificationsScreen'

jest.mock('../accounts/api', () => ({ useSession: jest.fn() }))
jest.mock('../api/client', () => ({ request: jest.fn(), requestWithoutBody: jest.fn() }))
jest.mock('../api/media', () => ({
  useMediaSources: () => (url: string | null | undefined) => (url ? { uri: url } : null),
}))
jest.mock('../email/api', () => ({ useEmailPreferences: jest.fn() }))
jest.mock('../profile/api', () => ({ getMe: jest.fn() }))
jest.mock('expo-router', () => ({
  usePathname: () => '/notifications',
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
}))

/** Ce que le serveur rendrait : le nombre de la cloche et la première page de l'Activité. */
let serverCount = 0
let page = notificationPageOf([replyNotification])
let pageReads = 0

beforeEach(() => {
  serverCount = 0
  page = notificationPageOf([replyNotification])
  pageReads = 0
  mockSession({ user: { id: 'u5', name: 'Inès' } })
  jest.mocked(useEmailPreferences).mockReturnValue({
    data: repliesNowPreferences,
    isSuccess: true,
    isError: false,
  } as unknown as ReturnType<typeof useEmailPreferences>)
  jest
    .mocked(request)
    .mockReset()
    .mockImplementation(async (path: string) => {
      if (path === '/v1/notifications/unread') return { ok: true, data: { count: serverCount } }
      if (path.startsWith('/v1/notifications')) {
        pageReads += 1
        return { ok: true, data: page }
      }
      return { ok: false, error: 'network' }
    })
  // « Vu » : le serveur remet la cloche à zéro.
  jest
    .mocked(requestWithoutBody)
    .mockReset()
    .mockImplementation(async () => {
      serverCount = 0
      return { ok: true, data: null }
    })
})

const fresh = (count: number) => fr.t(($) => $.notifications.newNotifications, { count })

/** Une notification arrive pour le membre : le serveur la compte et envoie `me:notifications`. */
const arrives = async (count: number, queryClient: Parameters<typeof liveSignal>[0]) => {
  serverCount = count
  await liveSignal(queryClient, { topic: 'me', kind: 'notifications' })
}

describe('the open Activity in real time, with its real hooks', () => {
  it('shows the button when a notification arrives after the page was marked seen', async () => {
    serverCount = 1
    const { queryClient } = await renderWithProviders(<NotificationsScreen />)
    await act(async () => {})
    expect(requestWithoutBody).toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: fresh(1) })).toBeNull()

    await arrives(1, queryClient)

    expect(screen.getByRole('button', { name: fresh(1) })).toBeTruthy()
  })

  it('shows the button again for a second notification, after the first was brought in', async () => {
    const { queryClient } = await renderWithProviders(<NotificationsScreen />)
    await act(async () => {})
    await arrives(1, queryClient)

    // Le toucher relit la liste (la nouvelle en tête, une nouvelle heure du serveur) et la marque vue.
    const later = '2026-10-20T12:45:00.000Z'
    page = notificationPageOf(
      [{ ...commentNotification, at: later }, replyNotification],
      null,
      later,
    )
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: fresh(1) }))
    })
    await act(async () => {})
    expect(pageReads).toBe(2)
    expect(screen.queryByRole('button', { name: fresh(1) })).toBeNull()

    // Une seconde réponse arrive pendant la lecture.
    await arrives(1, queryClient)

    expect(screen.getByRole('button', { name: fresh(1) })).toBeTruthy()
  })

  it('keeps the page as it was opened when nothing new came in', async () => {
    serverCount = 2
    await renderWithProviders(<NotificationsScreen />)
    await act(async () => {})
    expect(screen.queryByRole('button', { name: /^\d+ nouvelles? notifications?$/ })).toBeNull()
    expect(pageReads).toBe(1)
    expect(notificationsAsOf).toBe(page.asOf)
  })
})
