// Copyright (c) 2026 The Brave Authors. All rights reserved.
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this file,
// You can obtain one at https://mozilla.org/MPL/2.0/.

import { sendWithPromise } from '//resources/js/cr.js'
import { isMac } from '//resources/js/platform.js'

import { loadTimeData } from '../i18n_setup.js'
import { routes } from '../route.js'
import { Router } from '../router.js'

import {
  SettingsSystemPageElement as SettingsSystemPageElementChromium
} from './system_page-chromium.js'

function getCdpStatus(settings: CdpSettings, previousPort = settings.port) {
  if (settings.address.endsWith(':' + settings.port)) {
    return settings.address
  }
  return loadTimeData.getString(settings.address || previousPort !== settings.port
    ? 'ecomCdpPortRestart' : 'ecomCdpPortUnavailable')
}

interface CdpSettings {
  port: number
  address: string
  allowed: boolean
}

// Declaration-merge the Brave-only members onto the upstream class type so
// the lit_mangler-injected template (typed with `this: SettingsSystemPageElement`
// via the upstream system_page.html.ts import) type-checks.
declare module './system_page-chromium.js' {
  interface SettingsSystemPageElement {
    shortcutsSupported_: boolean
    isMac_: boolean
    warnBeforeQuittingLabel_: string
    onShortcutsClick_(): void
    cdpSettings_: CdpSettings | undefined
    cdpSaving_: boolean
    cdpStatus_: string
    onCdpPortSaveClick_(event: Event): void
    onCdpPortSubmit_(event: SubmitEvent): Promise<void>
  }
}

class SettingsSystemPageElement extends SettingsSystemPageElementChromium {
  static override get properties() {
    return {
      ...super.properties,
      shortcutsSupported_: { type: Boolean },
      isMac_: { type: Boolean },
      warnBeforeQuittingLabel_: { type: String },
      cdpSettings_: { state: true },
      cdpSaving_: { state: true },
      cdpStatus_: { state: true },
    }
  }

  override accessor shortcutsSupported_: boolean =
      loadTimeData.getBoolean('areShortcutsSupported')
  override accessor isMac_: boolean = isMac

  // 'warnBeforeQuitting' is only registered as a localized string on mac
  // (see settings_localized_strings_provider.cc), so this must not be read
  // unconditionally: doing so would CHECK-fail on every other platform. The
  // `isMac` guard (evaluated at field-initialization time, not a reactive
  // read) keeps it from ever calling into loadTimeData outside of mac.
  override accessor warnBeforeQuittingLabel_: string =
      isMac ? loadTimeData.getString('warnBeforeQuitting') : ''

  override accessor cdpSettings_: CdpSettings | undefined = undefined
  override accessor cdpSaving_: boolean = false
  override accessor cdpStatus_: string = ''

  override connectedCallback() {
    super.connectedCallback()
    if (loadTimeData.getBoolean('ecomCdpSettingsSupported')) {
      void sendWithPromise<CdpSettings>('ecomCdpSettingsGet').then(settings => {
        this.cdpSettings_ = settings
        this.cdpStatus_ = getCdpStatus(settings)
      }).catch(() => {
        this.cdpStatus_ = loadTimeData.getString('ecomCdpPortSaveError')
      })
    }
  }

  override onCdpPortSaveClick_(event: Event) {
    (event.currentTarget as HTMLElement).closest('form')?.requestSubmit()
  }

  override async onCdpPortSubmit_(event: SubmitEvent) {
    event.preventDefault()
    const input = (event.currentTarget as HTMLFormElement)
        .querySelector<HTMLInputElement>('input')
    if (!input?.checkValidity() || !this.cdpSettings_?.allowed ||
        this.cdpSaving_) {
      return
    }
    const previousPort = this.cdpSettings_.port
    this.cdpSaving_ = true
    try {
      this.cdpSettings_ = await sendWithPromise<CdpSettings>(
          'ecomCdpSettingsSet', input.valueAsNumber)
      this.cdpStatus_ = getCdpStatus(this.cdpSettings_, previousPort)
    } catch {
      this.cdpStatus_ = loadTimeData.getString('ecomCdpPortSaveError')
    } finally {
      this.cdpSaving_ = false
    }
  }

  override onShortcutsClick_() {
    Router.getInstance().navigateTo(routes.SHORTCUTS)
  }
}

export { SettingsSystemPageElement }
export * from './system_page-chromium.js'

// Register the Brave subclass instead of the upstream class. The matching
// `customElements.define` in upstream system_page.ts is patched out (see
// patches/chrome-browser-resources-settings-system_page-system_page.ts.patch).
customElements.define(
    SettingsSystemPageElement.is, SettingsSystemPageElement)
