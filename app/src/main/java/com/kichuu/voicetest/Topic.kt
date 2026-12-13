package com.kichuu.voicetest

// Must match the same rule in the Worker
fun topicFor(name: String) = "p_" + name.lowercase().replace(Regex("[^a-z0-9_.~-]"), "_")
