import { describe, expect, it } from 'vitest'
import { NetworkConfig as NetworkConfigPb } from '../src/generated/proto/api_manage'
import { DEFAULT_NETWORK_CONFIG } from '../src/types/network'
import {
  draftFromPatch,
  patchFromDraft,
  type NetworkConfigPatch,
} from '../src/types/network-defaults'

describe('network defaults patch serialization', () => {
  it('omits non-API common.Flags fields so strict proto JSON deserializers accept values', () => {
    const baseline = DEFAULT_NETWORK_CONFIG()
    const draft = DEFAULT_NETWORK_CONFIG()
    draft.bind_device = false

    const patch = patchFromDraft(baseline, draft)
    const rawValues = patch.values as Record<string, unknown>

    expect(patch.set_fields).toEqual(['bind_device'])
    expect(rawValues.bind_device).toBe(false)
    expect(rawValues).not.toHaveProperty('disable_relay_kcp')
    expect(rawValues).not.toHaveProperty('disable_relay_quic')
    expect(rawValues).not.toHaveProperty('enable_relay_foreign_network_kcp')
    expect(rawValues).not.toHaveProperty('enable_relay_foreign_network_quic')

    // Mirror Rust pbjson strict deserialization: unknown fields must fail here.
    expect(() =>
      NetworkConfigPb.fromJson(rawValues as any, { ignoreUnknownFields: false }),
    ).not.toThrow()
  })

  it('preserves previously saved fields across subsequent edits', () => {
    const existing: NetworkConfigPatch = {
      values: {
        enable_quic_proxy: true,
        mtu: 1380,
      } as any,
      set_fields: ['enable_quic_proxy', 'mtu'],
      clear_fields: [],
    }
    const baseline = draftFromPatch(existing)
    const draft = draftFromPatch(existing)
    draft.bind_device = false
    draft.enable_udp_fec = true

    const next = patchFromDraft(baseline, draft, existing)
    expect(next.set_fields.sort()).toEqual([
      'bind_device',
      'enable_quic_proxy',
      'enable_udp_fec',
      'mtu',
    ])
    expect((next.values as any).enable_quic_proxy).toBe(true)
    expect((next.values as any).mtu).toBe(1380)
    expect((next.values as any).bind_device).toBe(false)
    expect((next.values as any).enable_udp_fec).toBe(true)
    expect(() =>
      NetworkConfigPb.fromJson(next.values as any, { ignoreUnknownFields: false }),
    ).not.toThrow()
  })

  it('maps vpn_portal_enabled and vpn_portal_wireguard_listen to backend enum names', () => {
    const existing: NetworkConfigPatch = {
      values: {
        vpn_portal_config: {
          enabled: true,
          wireguard_listen: '0.0.0.0:22022',
        },
      } as any,
      set_fields: ['vpn_portal_enabled', 'vpn_portal_wireguard_listen'],
      clear_fields: [],
    }

    const baseline = draftFromPatch(existing)
    expect(baseline.vpn_portal_config?.enabled).toBe(true)
    expect(baseline.vpn_portal_config?.wireguard_listen).toBe('0.0.0.0:22022')

    const draft = draftFromPatch(existing)
    draft.vpn_portal_config = {
      ...draft.vpn_portal_config!,
      enabled: false,
    }
    const next = patchFromDraft(baseline, draft, existing)
    expect(next.set_fields.sort()).toEqual([
      'vpn_portal_enabled',
      'vpn_portal_wireguard_listen',
    ])
    expect((next.values as any).vpn_portal_config?.enabled).toBe(false)
    expect((next.values as any).vpn_portal_config?.wireguard_listen).toBe('0.0.0.0:22022')
    expect(() =>
      NetworkConfigPb.fromJson(next.values as any, { ignoreUnknownFields: false }),
    ).not.toThrow()
  })

  it('preserves explicit empty lists and drops cleared optional scalars from set_fields', () => {
    const existing: NetworkConfigPatch = {
      values: {
        mtu: 1380,
        instance_recv_bps_limit: '9007199254740993',
      } as any,
      set_fields: ['mtu', 'instance_recv_bps_limit'],
      clear_fields: [],
    }
    const baseline = draftFromPatch(existing)
    expect(baseline.instance_recv_bps_limit).toBe('9007199254740993')

    const draft = draftFromPatch(existing)
    draft.mtu = null
    draft.listener_urls = []

    const next = patchFromDraft(baseline, draft, existing)
    expect(next.set_fields.sort()).toEqual(['instance_recv_bps_limit', 'listener_urls'])
    expect((next.values as any).mtu).toBeUndefined()
    expect((next.values as any).instance_recv_bps_limit).toBe('9007199254740993')
    expect(() =>
      NetworkConfigPb.fromJson(next.values as any, { ignoreUnknownFields: false }),
    ).not.toThrow()
  })
})
