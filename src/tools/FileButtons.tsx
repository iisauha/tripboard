import { Actions } from '../Form'

// An installed app has no tabs to open a PDF in. Its share button does that job.
const installed = () => window.matchMedia('(display-mode: standalone)').matches

// How every file opens, whether someone saved it or the app made it.
export function FileButtons({ file, url }: { file: File; url: string }) {
  // A phone's share menu also saves the file, so a phone needs no download button.
  const canShare = window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })
  const inTab = file.type === 'application/pdf' && !installed()
  return (
    <Actions>
      {inTab && <a className="button primary" href={url} target="_blank" rel="noopener">Open</a>}
      {canShare
        ? <button className={inTab ? undefined : 'primary'} onClick={() => void navigator.share({ files: [file] }).catch(() => {})}>{installed() ? 'Open or share' : 'Share'}</button>
        : <a className={inTab ? 'button second' : 'button primary'} href={url} download={file.name}>Download</a>}
    </Actions>
  )
}
