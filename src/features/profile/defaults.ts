import type { Profile } from '../../types/profile'

export function demoProfile(): Profile {
  return {
    name: 'Void', handle: 'void', bio: 'Somewhere between music and code.',
    mood: 'Ночной вайб', theme: { name: 'Midnight' },
    visibility: { track: true, album: true, artist: true },
    socials: [
      { id: 'demo-spotify', label: 'Spotify', url: 'https://open.spotify.com/' },
      { id: 'demo-lastfm', label: 'Last.fm', url: 'https://www.last.fm/' },
    ],
    trackOfDay: 'after-dark',
    music: [
      { id: 'after-dark', kind: 'track', title: 'After Dark', artist: 'Mr.Kitty', url: 'https://open.spotify.com/track/2LKOHdMsL0K9KwcPRlJK2v' },
      { id: 'blonde', kind: 'album', title: 'Blonde', artist: 'Frank Ocean' },
      { id: 'currents', kind: 'album', title: 'Currents', artist: 'Tame Impala' },
      { id: 'am', kind: 'album', title: 'AM', artist: 'Arctic Monkeys' },
      { id: 'weeknd', kind: 'artist', title: 'The Weeknd' },
      { id: 'joji', kind: 'artist', title: 'Joji' },
      { id: 'arctic', kind: 'artist', title: 'Arctic Monkeys' },
      { id: 'cas', kind: 'artist', title: 'Cigarettes After Sex' },
    ],
  }
}

export function blankProfile(): Profile {
  return { ...demoProfile(), name: '', handle: '', bio: '', music: [], socials: [], trackOfDay: undefined }
}
