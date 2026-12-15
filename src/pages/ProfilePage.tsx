import { ArrowDownRight, ArrowUpRight, AudioLines, Disc3, Link2, MoonStar, Pencil, Share2, Sparkles, UsersRound } from 'lucide-react'
import type { ReactNode } from 'react'
import { MusicArtwork, AppleStoreLink } from '../features/music/MusicArtwork'
import { openMusicLink } from '../services/telegram'
import { Artwork } from '../components/Artwork'
import { Empty } from '../components/Empty'
import type { ImageContext, Profile } from '../types/profile'

export function ProfilePage({ profile, images, onEdit, onShare, onMusic, mode = 'local', tabs, section = 'overview', wall, onFeatured }: {
  profile: Profile; images: ImageContext; onEdit?: () => void; onShare?: () => void;
  tabs?: ReactNode; section?: 'overview' | 'wall' | 'music'; wall?: ReactNode; onFeatured?: () => void
  onMusic?: () => void; mode?: 'local' | 'public' | 'preview' | 'connected'
}) {
  const cover = profile.coverId ? images.get(profile.coverId) : undefined
  const background = profile.backgroundId ? images.get(profile.backgroundId) : undefined
  const tracks = profile.music.filter((item) => item.kind === 'track')
  const avatar = profile.avatarId ? images.get(profile.avatarId) : undefined
  const track = profile.music.find((item) => item.kind === 'track' && item.id === profile.trackOfDay)
  const albums = profile.music.filter((item) => item.kind === 'album')
  const artists = profile.music.filter((item) => item.kind === 'artist')

  return <>
    {(mode === 'local' || onEdit) && <div className="page-intro profile-intro"><div><p className="eyebrow"><i /> Личное пространство</p><h1>Мой профиль</h1></div>
      <div className="actions">
        <button className="button secondary" onClick={onShare}><Share2 size={17} /> Поделиться</button>
        <button className="button primary" onClick={onEdit}><Pencil size={16} /> Редактировать</button>
      </div>
    </div>}
    {mode === 'public' && <div className="public-banner"><Sparkles size={17} /> Снимок профиля. Изменения владельца появятся только в новой ссылке.</div>}
    <section className="profile-card" aria-label="О профиле">
      <div className={`profile-cover cover-${profile.theme.name.toLowerCase()}`}>
        {cover && <img className="uploaded-cover" src={cover} alt="" />}
      </div>
      <div className="profile-info">
        {background && <img loading="lazy" className="profile-info-background" src={background} alt="" />}
        <div className="avatar">
          {avatar ? <img src={avatar} alt="" /> : <span className="avatar-orb"><i /><b /><em /></span>}
        </div>
        <div className="profile-description">
          {(mode === 'public' || mode === 'connected') ? <h1>{profile.name}</h1> : <h2>{profile.name || 'Ваше имя'}</h2>}
          <p className="handle">@{profile.handle || 'username'}</p>
          {profile.bio && <p className="bio">{profile.bio}</p>}
        </div>
        <span className="mood"><MoonStar size={16} />{profile.mood}</span>
      </div>
    </section>
    {tabs}
    {section === 'wall' ? wall : <div className={`profile-grid ${!profile.visibility.track && !profile.visibility.album ? 'only-aside' : ''} ${!profile.visibility.artist && !profile.socials.length ? 'only-main' : ''}`}>
      <div className="profile-column">
        {profile.visibility.track && <section className="content-section">
          <div className="profile-heading"><AudioLines size={19} /><h2>Трек дня</h2>
            {onFeatured && <button type="button" className="text-button section-link" onClick={onFeatured}>Выбрать</button>}
          </div>
          {track ? <div className="track-card">
            {track.catalog ? <MusicArtwork item={track.catalog} offer />
              : <Artwork seed={track.id} url={track.imageId ? images.get(track.imageId) : undefined} />}
            <div className="track-text"><h3>{track.title}</h3><p>{track.artist}</p></div>
            {track.catalog ? <AppleStoreLink href={track.catalog.url} /> : track.url && <a className="button play-button" href={track.url} target="_blank" rel="noreferrer" onClick={(event) => openMusicLink(event, track.url!)}><span>Слушать</span><ArrowUpRight size={19} /></a>}
          </div> : <Empty title="Трек дня пока не выбран">{onMusic && <button className="text-button" onClick={onMusic}>Открыть коллекцию <ArrowDownRight size={16} /></button>}</Empty>}
        </section>}
        {mode !== 'public' && profile.visibility.track && tracks.length > 0 && <section className="content-section">
          <div className="profile-heading"><AudioLines size={19} /><h2>Любимые треки</h2></div>
          <ul className="artist-list">{tracks.map((item) => <li key={item.id}>
            {item.catalog ? <MusicArtwork item={item.catalog} />
              : <Artwork seed={item.id} url={item.imageId ? images.get(item.imageId) : undefined} />}
            {item.url ? <a href={item.url} target="_blank" rel="noreferrer">{item.title}<ArrowUpRight size={15} /></a> : <span>{item.title}</span>}
            {item.artist && <small className="muted">{item.artist}</small>}
          </li>)}</ul>
        </section>}
        {profile.visibility.album && <section className="content-section">
          <div className="profile-heading"><Disc3 size={19} /><h2>Любимые альбомы</h2>
            {onMusic && <button className="text-button section-link" onClick={onMusic}>Коллекция <ArrowUpRight size={15} /></button>}
          </div>
          {albums.length ? <ul className="album-grid">
            {albums.map((item) => <li className="album-card" key={item.id}>
              {item.catalog ? <MusicArtwork item={item.catalog} />
              : <Artwork seed={item.id} url={item.imageId ? images.get(item.imageId) : undefined} />}
              <h3>{item.url ? <a href={item.url} target="_blank" rel="noreferrer">{item.title} <ArrowUpRight size={13} /></a> : item.title}</h3>
              {item.artist && <p>{item.artist}</p>}
            </li>)}
          </ul> : <Empty title="Альбомов пока нет" />}
        </section>}
      </div>
      <div className="profile-column">
        {profile.visibility.artist && <section className="content-section">
          <div className="profile-heading"><UsersRound size={19} /><h2>Любимые исполнители</h2></div>
          {artists.length ? <ul className="artist-list">{artists.map((item) => <li key={item.id}>
            {item.catalog ? <MusicArtwork item={item.catalog} />
              : <Artwork seed={item.id} url={item.imageId ? images.get(item.imageId) : undefined} />}
            {item.url ? <a href={item.url} target="_blank" rel="noreferrer">{item.title} <ArrowUpRight size={15} /></a> : <span>{item.title}</span>}
          </li>)}</ul> : <Empty title="Исполнителей пока нет" />}
        </section>}
        {section !== 'music' && !!profile.socials.length && <section className="content-section">
          <div className="profile-heading"><Link2 size={19} /><h2>Ссылки</h2></div>
          <ul className="social-list">{profile.socials.map((item) => <li key={item.id}>
            <a className="button secondary" href={item.url} target="_blank" rel="noreferrer">{item.label} <ArrowUpRight size={15} /></a>
          </li>)}</ul>
        </section>}
      </div>
    </div>}
  </>
}
