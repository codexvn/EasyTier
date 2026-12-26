import {
  DEFAULT_NETWORK_CONFIG,
  NetworkConfig,
  normalizeNetworkConfig,
  toBackendNetworkConfig,
} from './network'

/** Sparse network-level defaults shared with the backend patch model. */
export interface NetworkConfigPatch {
  values: NetworkConfig
  set_fields: string[]
  clear_fields: string[]
}

export interface NetworkDefaultFieldSpec {
  /** Backend `NetworkConfigField` serde name (snake_case). */
  readonly field: string
  /** Path inside `NetworkConfig` JSON. */
  readonly path: readonly string[]
  /** Repeated list fields where absence means an explicit empty list. */
  readonly isList?: boolean
}

/**
 * Field specs the network settings may default. Mirrors the backend
 * `NetworkConfigField::NETWORK_DEFAULTS` list; member-only fields (VPN
 * portal clients and keys) and central-owned fields stay out.
 */
export const NETWORK_DEFAULT_FIELDS: ReadonlyArray<NetworkDefaultFieldSpec> = [
  { field: 'listener_urls', path: ['listener_urls'], isList: true },
  { field: 'latency_first', path: ['latency_first'] },
  { field: 'dev_name', path: ['dev_name'] },
  { field: 'use_smoltcp', path: ['use_smoltcp'] },
  { field: 'disable_ipv6', path: ['disable_ipv6'] },
  { field: 'enable_kcp_proxy', path: ['enable_kcp_proxy'] },
  { field: 'disable_kcp_input', path: ['disable_kcp_input'] },
  { field: 'disable_p2p', path: ['disable_p2p'] },
  { field: 'bind_device', path: ['bind_device'] },
  { field: 'no_tun', path: ['no_tun'] },
  { field: 'enable_exit_node', path: ['enable_exit_node'] },
  { field: 'relay_all_peer_rpc', path: ['relay_all_peer_rpc'] },
  { field: 'multi_thread', path: ['multi_thread'] },
  { field: 'enable_relay_network_whitelist', path: ['enable_relay_network_whitelist'] },
  { field: 'relay_network_whitelist', path: ['relay_network_whitelist'], isList: true },
  { field: 'enable_manual_routes', path: ['enable_manual_routes'] },
  { field: 'routes', path: ['routes'], isList: true },
  { field: 'exit_nodes', path: ['exit_nodes'], isList: true },
  { field: 'proxy_forward_by_system', path: ['proxy_forward_by_system'] },
  { field: 'disable_encryption', path: ['disable_encryption'] },
  { field: 'enable_socks5', path: ['enable_socks5'] },
  { field: 'socks5_port', path: ['socks5_port'] },
  { field: 'disable_udp_hole_punching', path: ['disable_udp_hole_punching'] },
  { field: 'mtu', path: ['mtu'] },
  { field: 'mapped_listeners', path: ['mapped_listeners'], isList: true },
  { field: 'enable_magic_dns', path: ['enable_magic_dns'] },
  { field: 'enable_private_mode', path: ['enable_private_mode'] },
  { field: 'enable_quic_proxy', path: ['enable_quic_proxy'] },
  { field: 'disable_quic_input', path: ['disable_quic_input'] },
  { field: 'port_forwards', path: ['port_forwards'], isList: true },
  { field: 'disable_sym_hole_punching', path: ['disable_sym_hole_punching'] },
  { field: 'p2p_only', path: ['p2p_only'] },
  { field: 'disable_tcp_hole_punching', path: ['disable_tcp_hole_punching'] },
  { field: 'lazy_p2p', path: ['lazy_p2p'] },
  { field: 'need_p2p', path: ['need_p2p'] },
  { field: 'instance_recv_bps_limit', path: ['instance_recv_bps_limit'] },
  { field: 'disable_upnp', path: ['disable_upnp'] },
  { field: 'ipv6_public_addr_auto', path: ['ipv6_public_addr_auto'] },
  { field: 'disable_relay_data', path: ['disable_relay_data'] },
  { field: 'enable_udp_broadcast_relay', path: ['enable_udp_broadcast_relay'] },
  { field: 'prefer_peer_relay', path: ['prefer_peer_relay'] },
  { field: 'enable_udp_fec', path: ['enable_udp_fec'] },
  { field: 'enable_udp_fec_kcp', path: ['enable_udp_fec_kcp'] },
  { field: 'enable_udp_fec_quic', path: ['enable_udp_fec_quic'] },
  { field: 'proxy_cidrs', path: ['proxy_cidrs'], isList: true },
  { field: 'vpn_portal_enabled', path: ['vpn_portal_config', 'enabled'] },
  { field: 'vpn_portal_wireguard_listen', path: ['vpn_portal_config', 'wireguard_listen'] },
]

export const NETWORK_DEFAULT_FIELD_PATHS: ReadonlyArray<readonly string[]> =
  NETWORK_DEFAULT_FIELDS.map((entry) => entry.path)

const FIELD_BY_NAME = new Map<string, NetworkDefaultFieldSpec>(
  NETWORK_DEFAULT_FIELDS.map((entry) => [entry.field, entry]),
)

function readPath(source: any, path: readonly string[]): any {
  let current = source
  for (const part of path) {
    if (current == null || typeof current !== 'object') return undefined
    current = current[part]
  }
  return current
}

function writePath(target: any, path: readonly string[], value: any): void {
  let current = target
  for (const part of path.slice(0, -1)) {
    if (current[part] == null || typeof current[part] !== 'object') {
      current[part] = {}
    }
    current = current[part]
  }
  current[path[path.length - 1]!] = value
}

/** A draft the editor starts from: explicit values only where set. */
export function draftFromPatch(patch: NetworkConfigPatch): NetworkConfig {
  const draft: any = DEFAULT_NETWORK_CONFIG()
  const normalized = normalizeNetworkConfig(patch.values ?? ({} as NetworkConfig))
  for (const field of patch.set_fields ?? []) {
    const entry = FIELD_BY_NAME.get(field)
    if (!entry) continue
    const value = readPath(normalized as any, entry.path)
    writePath(draft, entry.path, entry.isList ? (Array.isArray(value) ? value : []) : value)
  }
  return draft as NetworkConfig
}

/**
 * Diff an edited draft against its baseline into a sparse patch, preserving
 * any fields already present on `existing`. The resulting `values` payload is
 * serialized through `toBackendNetworkConfig` so non-API flag fields and
 * UI-only values never leak to the backend's strict proto JSON deserializer.
 */
export function patchFromDraft(
  baseline: NetworkConfig,
  draft: NetworkConfig,
  existing?: NetworkConfigPatch,
): NetworkConfigPatch {
  const existingSet = new Set(existing?.set_fields ?? [])
  const clearFields = new Set(existing?.clear_fields ?? [])
  const candidateSet = new Set<string>()
  const baselineJson = baseline as any
  const draftJson = draft as any
  const rawValues: any = {}

  for (const entry of NETWORK_DEFAULT_FIELDS) {
    const before = readPath(baselineJson, entry.path)
    const after = readPath(draftJson, entry.path)
    const changed =
      JSON.stringify(before ?? null) !== JSON.stringify(after ?? null)

    if (changed) {
      if (entry.isList) {
        writePath(rawValues, entry.path, Array.isArray(after) ? after : [])
        candidateSet.add(entry.field)
        clearFields.delete(entry.field)
      } else if (after === undefined || after === null) {
        clearFields.delete(entry.field)
      } else {
        writePath(rawValues, entry.path, after)
        candidateSet.add(entry.field)
        clearFields.delete(entry.field)
      }
    } else if (existingSet.has(entry.field)) {
      const preserved = entry.isList ? (Array.isArray(after) ? after : []) : after
      if (entry.isList || (preserved !== undefined && preserved !== null)) {
        writePath(rawValues, entry.path, preserved)
        candidateSet.add(entry.field)
        clearFields.delete(entry.field)
      }
    }
  }

  const values = toBackendNetworkConfig(rawValues as NetworkConfig)
  const setFields = Array.from(candidateSet).filter((field) => {
    const entry = FIELD_BY_NAME.get(field)
    if (!entry) return false
    if (entry.isList) return true
    const serialized = readPath(values as any, entry.path)
    return serialized !== undefined && serialized !== null
  })

  return {
    values,
    set_fields: setFields,
    clear_fields: Array.from(clearFields),
  }
}
