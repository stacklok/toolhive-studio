import { describe, it, expect } from 'vitest'
import { isValidAllowedHost } from '../form-schema-mcp'

describe('isValidAllowedHost', () => {
  it('accepts domain names and leading-dot subdomain wildcards', () => {
    expect(isValidAllowedHost('example.com')).toBe(true)
    expect(isValidAllowedHost('db.internal.example.com')).toBe(true)
    expect(isValidAllowedHost('.example.com')).toBe(true)
    expect(isValidAllowedHost('.sub.example.co.uk')).toBe(true)
  })

  it('accepts valid IPv4 literals', () => {
    expect(isValidAllowedHost('10.0.0.5')).toBe(true)
    expect(isValidAllowedHost('192.168.1.10')).toBe(true)
    expect(isValidAllowedHost('127.0.0.1')).toBe(true)
    expect(isValidAllowedHost('0.0.0.0')).toBe(true)
    expect(isValidAllowedHost('255.255.255.255')).toBe(true)
  })

  it('accepts valid IPv6 literals', () => {
    expect(isValidAllowedHost('::1')).toBe(true)
    expect(isValidAllowedHost('fd00::1')).toBe(true)
    expect(isValidAllowedHost('2001:db8::8a2e:370:7334')).toBe(true)
  })

  it('rejects invalid hosts, out-of-range IPs, ports, and URLs', () => {
    expect(isValidAllowedHost('232342')).toBe(false)
    expect(isValidAllowedHost('localhost')).toBe(false)
    expect(isValidAllowedHost('256.0.0.1')).toBe(false)
    expect(isValidAllowedHost('10.0.0.01')).toBe(false)
    expect(isValidAllowedHost('10.0.0')).toBe(false)
    expect(isValidAllowedHost('192.168.1.1:8080')).toBe(false)
    expect(isValidAllowedHost('example.com:443')).toBe(false)
    expect(isValidAllowedHost('https://example.com')).toBe(false)
    expect(isValidAllowedHost('[::1]')).toBe(false)
    expect(isValidAllowedHost('not:valid:ip')).toBe(false)
  })
})
