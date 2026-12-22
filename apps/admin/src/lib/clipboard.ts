import { toast } from 'sonner'

/** The Clipboard API only exists on HTTPS and localhost, and this page is usually opened over plain HTTP on a LAN. */
export async function copyText(text: string) {
  try {
    if (navigator.clipboard) await navigator.clipboard.writeText(text)
    else {
      const area = document.createElement('textarea')
      area.value = text
      area.style.position = 'fixed'
      document.body.append(area)
      area.select()
      const copied = document.execCommand('copy')
      area.remove()
      if (!copied) throw new Error()
    }
    toast.success('已複製')
  } catch {
    toast.error('無法複製，請手動選取')
  }
}
