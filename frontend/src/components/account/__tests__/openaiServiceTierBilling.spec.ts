import { describe, expect, it } from 'vitest'
import {
  OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_EXTRA_KEY,
  isCustomOpenAIBaseUrl
} from '../openaiServiceTierBilling'

describe('openaiServiceTierBilling', () => {
  it('exports the canonical snake_case extra key', () => {
    expect(OPENAI_IGNORE_DEFAULT_SERVICE_TIER_DOWNGRADE_EXTRA_KEY).toBe(
      'openai_ignore_default_service_tier_downgrade'
    )
  })

  it.each([
    ['', false],
    ['   ', false],
    [null, false],
    [undefined, false],
    ['https://api.openai.com', false],
    ['https://api.openai.com/', false],
    ['https://api.openai.com/v1', false],
    ['HTTPS://API.OPENAI.COM/v1/', false],
    ['https://api.openai.com./v1', false],
    ['https://api.openai.com:443/v1', false],
    ['https://gov.api.openai.com/v1', false],
    ['https://EU.API.OPENAI.COM./v1', false],
    ['https://mtls-us.api.openai.com', false],
    ['https://chatgpt.com/backend-api/codex', false],
    ['https://api.openai.com.relay.example/v1', true],
    ['http://127.0.0.1:8080', true],
    ['http://[::1]:8080/v1', true],
    ['http://localhost:8080/v1', true],
    ['https://codex-relay.example.com/v1', true],
    ['https://', false],
    ['not-a-url', false],
    ['ftp://relay.example.com', false]
  ])('isCustomOpenAIBaseUrl(%j) === %s', (input, want) => {
    expect(isCustomOpenAIBaseUrl(input)).toBe(want)
  })
})
