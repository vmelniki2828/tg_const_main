const dns = require('node:dns');

// Container DNS can fail even when outbound DNS and HTTPS are reachable.
function lookupWithPublicFallback(hostname, options, callback) {
  dns.lookup(hostname, options, (error, address, family) => {
    if (!error || !['EAI_AGAIN', 'ENOTFOUND'].includes(error.code)) {
      return callback(error, address, family);
    }
    const resolver = new dns.Resolver({ timeout: 2000, tries: 1 });
    resolver.setServers(['1.1.1.1', '8.8.8.8']);
    resolver.resolve4(hostname, (fallbackError, addresses) => {
      if (fallbackError || !addresses?.length) return callback(fallbackError || error);
      if (options?.all) return callback(null, addresses.map(address => ({ address, family: 4 })));
      callback(null, addresses[0], 4);
    });
  });
}

module.exports = { lookupWithPublicFallback };
