#ifndef BRAVE_BROWSER_ECOM_SHOP_CONTAINER_SERVICE_H_
#define BRAVE_BROWSER_ECOM_SHOP_CONTAINER_SERVICE_H_

#include <memory>
#include <string>
#include <string_view>

#include "base/functional/callback_forward.h"

class GURL;
class Profile;
namespace base {
class DictValue;
}
namespace content {
class NavigationHandle;
class WebUIMessageHandler;
}
namespace ecom {
bool IsTaobaoBuyerContainer(Profile* profile, std::string_view container_id);
bool IsTaobaoMerchantContainer(Profile* profile, std::string_view container_id);
bool IsMerchantShopContainer(Profile* profile, std::string_view container_id);
GURL GetShopHomepage(Profile* profile, const std::string& container_id);
void MaybeSelectShopHomepageLogin(content::NavigationHandle* navigation);
// Both trusted settings UI and authenticated native CLI use this contract.
void RunShopCommand(Profile* profile,
                    std::string request,
                    base::OnceCallback<void(std::string)> callback);
// Available through the authenticated native mailbox.
void RunShopTaskCommand(Profile* profile,
                        const base::DictValue& request,
                        base::OnceCallback<void(base::DictValue)> callback);
int GetShopTaskPendingTakeoverCount(Profile* profile);
std::unique_ptr<content::WebUIMessageHandler> CreateShopSettingsHandler();
}  // namespace ecom
#endif
