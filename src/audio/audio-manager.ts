import { type AmbientId, AUDIO_ASSETS, type AudioCategory, audioUrl, type EffectId, type MusicId, type SoundId } from '../assets/manifest'
import { loadMuted, saveMuted } from './preferences'

const CATEGORY_GAIN: Record<AudioCategory, number> = { music: 0.35, ambient: 0.24, effects: 0.8, ui: 0.7 }
const soundIds = Object.keys(AUDIO_ASSETS) as SoundId[]

export class AudioManager {
  private context: AudioContext | null = null
  private master: GainNode | null = null
  private categories: Record<AudioCategory, GainNode> | null = null
  private buffers = new Map<SoundId, AudioBuffer>()
  private decoded = new Set<SoundId>()
  private fetched = new Map<SoundId, Promise<ArrayBuffer | null>>()
  private preloadPromise: Promise<void> | null = null
  private decoding: Promise<void> | null = null
  private musicSource: AudioBufferSourceNode | null = null
  private ambientSource: AudioBufferSourceNode | null = null
  private effectSources = new Set<AudioBufferSourceNode>()
  private currentMusic: MusicId | null = null
  private currentAmbient: AmbientId | null = null
  private unlocked = false
  private paused = false
  private attached = 0
  private muted = loadMuted()

  private readonly unlockOnGesture = (): void => {
    void this.unlock()
  }

  private readonly visibilityChanged = (): void => {
    if (document.hidden) this.pause()
    else this.resume()
  }

  get isMuted(): boolean {
    return this.muted
  }

  get isUnlocked(): boolean {
    return this.unlocked
  }

  get activeMusic(): MusicId | null {
    return this.currentMusic
  }

  get activeAmbient(): AmbientId | null {
    return this.currentAmbient
  }

  attach(): () => void {
    this.attached += 1
    if (this.attached === 1) {
      document.addEventListener('visibilitychange', this.visibilityChanged)
      window.addEventListener('pointerdown', this.unlockOnGesture, { passive: true })
      window.addEventListener('keydown', this.unlockOnGesture)
    }
    this.paused = document.hidden
    let released = false
    return () => {
      if (released) return
      released = true
      this.detach()
    }
  }

  private detach(): void {
    if (this.attached === 0) return
    this.attached -= 1
    if (this.attached > 0) return
    document.removeEventListener('visibilitychange', this.visibilityChanged)
    window.removeEventListener('pointerdown', this.unlockOnGesture)
    window.removeEventListener('keydown', this.unlockOnGesture)
    this.stopAll()
    this.unlocked = false
    this.paused = document.hidden
    this.decoding = null
    const context = this.context
    this.context = null
    this.master = null
    this.categories = null
    this.buffers.clear()
    this.decoded.clear()
    this.fetched.clear()
    this.preloadPromise = null
    if (context && context.state !== 'closed') void context.close().catch(() => undefined)
  }

  preload(): Promise<void> {
    if (this.preloadPromise) return this.preloadPromise
    this.preloadPromise = Promise.all(soundIds.map(async id => {
      if (this.fetched.has(id)) return
      const request = fetch(audioUrl(id))
        .then(response => (response.ok ? response.arrayBuffer() : null))
        .catch(() => null)
      this.fetched.set(id, request)
      await request
    })).then(() => undefined)
    return this.preloadPromise
  }

  async unlock(): Promise<void> {
    if (this.attached === 0) return
    let context = this.context
    if (!context) {
      try {
        const created = new AudioContext()
        const master = created.createGain()
        master.gain.value = this.muted ? 0 : 1
        master.connect(created.destination)
        const categories: Record<AudioCategory, GainNode> = {
          music: created.createGain(),
          ambient: created.createGain(),
          effects: created.createGain(),
          ui: created.createGain(),
        }
        for (const category of Object.keys(categories) as AudioCategory[]) {
          categories[category].gain.value = CATEGORY_GAIN[category]
          categories[category].connect(master)
        }
        this.context = created
        this.master = master
        this.categories = categories
        context = created
      } catch {
        return
      }
    }
    this.unlocked = true
    if (!this.paused && !document.hidden && context.state === 'suspended') {
      try {
        await context.resume()
      } catch {
        /* Audio stays suspended until the next user gesture. */
      }
    }
    void this.preload()
    this.ensureDecoded()
    this.startMusicIfReady()
    this.startAmbientIfReady()
  }

  private ensureDecoded(): void {
    if (!this.context || this.decoding) return
    const task = this.decodeAll()
    this.decoding = task
    void task.finally(() => {
      if (this.decoding === task) this.decoding = null
    })
  }

  private async decodeAll(): Promise<void> {
    const context = this.context
    if (!context) return
    await this.preload()
    if (this.context !== context) return
    for (const id of soundIds) {
      if (this.decoded.has(id)) continue
      const bytes = await this.fetched.get(id)
      if (this.context !== context) return
      if (bytes) {
        try {
          const buffer = await context.decodeAudioData(bytes.slice(0))
          if (this.context !== context) return
          this.buffers.set(id, buffer)
        } catch {
          /* Missing or invalid audio is silent and does not block gameplay. */
        }
      }
      this.decoded.add(id)
    }
    this.startMusicIfReady()
    this.startAmbientIfReady()
  }

  playMusic(id: MusicId | null): void {
    if (this.currentMusic === id) return
    this.currentMusic = id
    this.stopMusicSource()
    if (id) this.startMusicIfReady()
  }

  private startMusicIfReady(): void {
    const context = this.context
    const categories = this.categories
    const id = this.currentMusic
    if (!this.unlocked || !context || !categories || !id || this.musicSource || this.paused || document.hidden) return
    const buffer = this.buffers.get(id)
    if (!buffer) return
    const source = context.createBufferSource()
    source.buffer = buffer
    source.loop = AUDIO_ASSETS[id].loop
    source.connect(categories.music)
    source.onended = () => {
      if (this.musicSource === source) this.musicSource = null
      source.disconnect()
    }
    this.musicSource = source
    try {
      source.start(0)
    } catch {
      this.musicSource = null
      source.disconnect()
    }
  }

  private stopMusicSource(): void {
    const source = this.musicSource
    if (!source) return
    this.musicSource = null
    source.onended = null
    try {
      source.stop()
    } catch {
      /* The source may already have ended. */
    }
    source.disconnect()
  }

  playAmbient(id: AmbientId | null): void {
    if (this.currentAmbient === id) return
    this.currentAmbient = id
    this.stopAmbientSource()
    if (id) this.startAmbientIfReady()
  }

  private startAmbientIfReady(): void {
    const context = this.context
    const categories = this.categories
    const id = this.currentAmbient
    if (!this.unlocked || !context || !categories || !id || this.ambientSource || this.paused || document.hidden) return
    const buffer = this.buffers.get(id)
    if (!buffer) return
    const source = context.createBufferSource()
    source.buffer = buffer
    source.loop = AUDIO_ASSETS[id].loop
    source.connect(categories.ambient)
    source.onended = () => {
      if (this.ambientSource === source) this.ambientSource = null
      source.disconnect()
    }
    this.ambientSource = source
    try {
      source.start(0)
    } catch {
      this.ambientSource = null
      source.disconnect()
    }
  }

  private stopAmbientSource(): void {
    const source = this.ambientSource
    if (!source) return
    this.ambientSource = null
    source.onended = null
    try {
      source.stop()
    } catch {
      /* The source may already have ended. */
    }
    source.disconnect()
  }

  playEffect(id: EffectId): void {
    try {
      if (!this.unlocked || this.muted || this.paused || document.hidden) return
      const context = this.context
      const categories = this.categories
      if (!context || !categories) return
      const buffer = this.buffers.get(id)
      if (!buffer) return
      if (context.state === 'suspended') void context.resume().catch(() => undefined)
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(categories[AUDIO_ASSETS[id].category])
      this.effectSources.add(source)
      source.onended = () => {
        this.effectSources.delete(source)
        source.disconnect()
      }
      try {
        source.start(0)
      } catch {
        this.effectSources.delete(source)
        source.disconnect()
      }
    } catch {
      /* Audio is presentation-only and must never throw into gameplay. */
    }
  }

  setMuted(muted: boolean): boolean {
    this.muted = muted
    if (this.master && this.context) {
      this.master.gain.setTargetAtTime(muted ? 0 : 1, this.context.currentTime, 0.015)
    }
    return saveMuted(muted)
  }

  pause(): void {
    this.paused = true
    const context = this.context
    if (context && context.state === 'running') void context.suspend().catch(() => undefined)
  }

  resume(): void {
    if (document.hidden) return
    this.paused = false
    const context = this.context
    if (this.unlocked && context && context.state === 'suspended') void context.resume().catch(() => undefined)
    this.startMusicIfReady()
    this.startAmbientIfReady()
  }

  restartMusic(id: MusicId): void {
    this.stopAll()
    this.playMusic(id)
  }

  stopAll(): void {
    this.stopMusicSource()
    this.currentMusic = null
    this.stopAmbientSource()
    this.currentAmbient = null
    for (const source of this.effectSources) {
      source.onended = null
      try {
        source.stop()
      } catch {
        /* The source may already have ended. */
      }
      source.disconnect()
    }
    this.effectSources.clear()
  }
}

export const audioManager = new AudioManager()

export function getAudioManager(): AudioManager {
  return audioManager
}
