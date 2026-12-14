import { writeFileSync } from 'node:fs'

// All transports for the synthetic test server stay on this machine.
export function configureLoopback(conf, env, port) {
  if (![7880, 7890].includes(port)) throw Error('Invalid local media port')
  writeFileSync(
    conf,
    [
      'port: ' + port,
      'bind_addresses: [127.0.0.1]',
      'room:',
      '  auto_create: false',
      'rtc:',
      '  node_ip: 127.0.0.1',
      '  use_external_ip: false',
      '  use_ice_lite: true',
      '  enable_loopback_candidate: true',
      '  tcp_port: 0',
      '  udp_port: ' + (port + 2),
      '  ips:',
      '    includes: [127.0.0.1/32]',
      'logging:',
      '  level: error',
      'keys:',
      '  ' + env.LIVEKIT_API_KEY + ': ' + env.LIVEKIT_API_SECRET,
      '',
    ].join('\n'),
    { mode: 0o600 },
  )
}
