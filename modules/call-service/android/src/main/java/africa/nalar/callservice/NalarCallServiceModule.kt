package africa.nalar.callservice

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class NalarCallServiceModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("NalarCallService")

    Function("start") { title: String ->
      appContext.reactContext?.let { CallForegroundService.start(it, title) }
      Unit
    }

    Function("stop") {
      appContext.reactContext?.let { CallForegroundService.stop(it) }
      Unit
    }
  }
}
