export interface PopupMessage { type: string; orderId?: string | number; status?: string }

export function trustedPopupMessage(event: MessageEvent<unknown>, expectedOrigin: string): PopupMessage | null {
  if (event.origin !== expectedOrigin || !event.data || typeof event.data !== 'object') return null
  const value = event.data as Record<string, unknown>
  if (typeof value.type !== 'string') return null
  return { type: value.type, orderId: typeof value.orderId === 'string' || typeof value.orderId === 'number' ? value.orderId : undefined, status: typeof value.status === 'string' ? value.status : undefined }
}

export function openPaymentPopup(url: string): WindowProxy | null {
  const features = 'popup=yes,width=520,height=760,resizable=yes,scrollbars=yes'
  return window.open(url, 'sub2api-payment', features)
}
