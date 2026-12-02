// Copyright 2026 The Ecom Authors. MPL-2.0.
#ifndef BRAVE_BROWSER_ECOM_CDP_SETTINGS_H_
#define BRAVE_BROWSER_ECOM_CDP_SETTINGS_H_

#include "components/prefs/pref_service.h"

namespace ecom {

inline constexpr char kCdpPortPref[] = "ecom.cdp_port";
inline constexpr int kDefaultCdpPort = 9229;

inline bool IsValidCdpPort(int port) {
  return port >= 1024 && port <= 65535;
}

inline int ConfiguredCdpPort(const PrefService& local_state) {
  const int port = local_state.GetInteger(kCdpPortPref);
  return IsValidCdpPort(port) ? port : kDefaultCdpPort;
}

}  // namespace ecom

#endif  // BRAVE_BROWSER_ECOM_CDP_SETTINGS_H_
