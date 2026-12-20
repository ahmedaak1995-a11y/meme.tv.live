package tv.memi.app.data

data class TopicItem(
    val id: String,
    val name: String,
    val type: String = "tv",
    val iconUrl: String = ""
)

data class StreamSourceItem(
    val id: String,
    val label: String,
    val url: String,
    val format: String = "hls",
    val qualityTag: String = "HD",
    val latencyMs: Int = 0,
    val healthy: Boolean = true,
    val referer: String? = null,
    val userAgent: String? = null,
    val headers: Map<String, String> = emptyMap(),
    val kidHex: String? = null,
    val keyHex: String? = null,
    val originHost: String = "",
    val isIndependentHost: Boolean = true,
    val compatibleEngines: List<String> = emptyList(),
    val recommendedEngine: String? = null
)

data class ChannelItem(
    val id: String,
    val name: String,
    val topicId: String,
    val type: String = "tv",
    val logoUrl: String = "",
    val preferredEngine: String = "auto",
    val sources: List<StreamSourceItem> = emptyList()
)

data class BeinRepairStatus(
    val totalChannels: Int = 0,
    val readyChannels: Int = 0,
    val repairedServersTotal: Int = 0,
    val avgFastestLatencyMs: Int = 0,
    val lastRunAt: String? = null
)

data class BootstrapData(
    val siteName: String,
    val fgCode: String,
    val logoUrl: String = "",
    val tvTopics: List<TopicItem>,
    val radioTopics: List<TopicItem>,
    val beinChannels: List<ChannelItem>,
    val beinRepair: BeinRepairStatus
)

data class ChannelStreamsBundle(
    val channelId: String,
    val recommendedEngine: String,
    val officialPlayerUrl: String? = null,
    val sources: List<StreamSourceItem>
)
