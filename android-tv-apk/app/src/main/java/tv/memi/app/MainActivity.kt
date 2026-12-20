package tv.memi.app

import android.content.Context
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.core.view.WindowCompat
import kotlinx.coroutines.launch
import tv.memi.app.data.ApiClient
import tv.memi.app.data.BeinRepairStatus
import tv.memi.app.data.ChannelItem
import tv.memi.app.data.StreamSourceItem
import tv.memi.app.data.TopicItem
import tv.memi.app.ui.HomeScreen
import tv.memi.app.ui.MemiTab
import tv.memi.app.ui.PlayerScreen
import tv.memi.app.ui.theme.MemiTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, true)

        val prefs = getSharedPreferences("memi_tv_prefs", Context.MODE_PRIVATE)
        val initialBaseUrl = prefs.getString("base_url", null)
            ?.takeIf { it.isNotBlank() }
            ?: BuildConfig.APP_URL
        val initialApiKey = prefs.getString("x_api_key", null)
            ?.takeIf { it.isNotBlank() }
            ?: BuildConfig.X_API_KEY

        val apiClient = ApiClient(initialBaseUrl, initialApiKey)

        setContent {
            MemiTheme {
                val scope = rememberCoroutineScope()
                var baseUrl by remember { mutableStateOf(initialBaseUrl) }
                var apiKey by remember { mutableStateOf(initialApiKey) }

                var siteName by remember { mutableStateOf("ميمي - MEMI TV") }
                var activeTab by remember { mutableStateOf(if (apiKey.isBlank()) MemiTab.API else MemiTab.HOME) }
                var tvTopics by remember { mutableStateOf<List<TopicItem>>(emptyList()) }
                var radioTopics by remember { mutableStateOf<List<TopicItem>>(emptyList()) }
                var beinChannels by remember { mutableStateOf<List<ChannelItem>>(emptyList()) }
                var topicChannels by remember { mutableStateOf<List<ChannelItem>>(emptyList()) }
                var selectedTopicId by remember { mutableStateOf("") }
                var beinRepair by remember { mutableStateOf(BeinRepairStatus()) }

                var loading by remember { mutableStateOf(false) }
                var errorText by remember { mutableStateOf<String?>(null) }

                var activeChannel by remember { mutableStateOf<ChannelItem?>(null) }
                var activeSources by remember { mutableStateOf<List<StreamSourceItem>>(emptyList()) }
                var loadingStreams by remember { mutableStateOf(false) }
                var playerError by remember { mutableStateOf<String?>(null) }

                fun loadBootstrap() {
                    scope.launch {
                        loading = true
                        errorText = null
                        try {
                            val data = apiClient.fetchBootstrap()
                            siteName = data.siteName
                            tvTopics = data.tvTopics
                            radioTopics = data.radioTopics
                            beinChannels = data.beinChannels
                            beinRepair = data.beinRepair
                            if (selectedTopicId.isBlank() && data.tvTopics.isNotEmpty()) {
                                selectedTopicId = data.tvTopics.first().id
                            }
                        } catch (e: Exception) {
                            errorText = e.message ?: "تعذر الاتصال بالخادم"
                        } finally {
                            loading = false
                        }
                    }
                }

                fun loadTopicChannels(topic: TopicItem) {
                    selectedTopicId = topic.id
                    scope.launch {
                        loading = true
                        errorText = null
                        try {
                            topicChannels = apiClient.fetchChannelsByTopic(topic.id, topic.type)
                        } catch (e: Exception) {
                            errorText = e.message ?: "فشل تحميل قنوات الباقة"
                        } finally {
                            loading = false
                        }
                    }
                }

                fun openChannel(channel: ChannelItem, refresh: Boolean = false) {
                    activeChannel = channel
                    activeSources = channel.sources
                    playerError = null
                    loadingStreams = true
                    scope.launch {
                        try {
                            val bundle = apiClient.fetchChannelStreams(channel.id, channel.type, refresh)
                            activeSources = bundle.sources
                            if (bundle.sources.isEmpty()) {
                                playerError = "لم يتم العثور على سيرفرات صالحة حالياً"
                            }
                        } catch (e: Exception) {
                            if (activeSources.isEmpty()) {
                                playerError = e.message ?: "فشل جلب سيرفرات القناة"
                            }
                        } finally {
                            loadingStreams = false
                        }
                    }
                }

                LaunchedEffect(Unit) {
                    if (apiKey.isNotBlank()) {
                        loadBootstrap()
                    }
                }

                BackHandler(enabled = activeChannel != null) {
                    activeChannel = null
                    activeSources = emptyList()
                    playerError = null
                }

                val currentCh = activeChannel
                if (currentCh != null) {
                    PlayerScreen(
                        channel = currentCh,
                        sources = activeSources,
                        loadingStreams = loadingStreams,
                        errorMessage = playerError,
                        onBack = {
                            activeChannel = null
                            activeSources = emptyList()
                            playerError = null
                        },
                        onRetryFetch = { openChannel(currentCh, refresh = true) }
                    )
                } else {
                    HomeScreen(
                        siteName = siteName,
                        activeTab = activeTab,
                        onSelectTab = { tab ->
                            activeTab = tab
                            if (tab == MemiTab.TV && tvTopics.isNotEmpty() && topicChannels.isEmpty()) {
                                loadTopicChannels(tvTopics.first())
                            } else if (tab == MemiTab.RADIO && radioTopics.isNotEmpty()) {
                                loadTopicChannels(radioTopics.first())
                            }
                        },
                        tvTopics = tvTopics,
                        radioTopics = radioTopics,
                        beinChannels = beinChannels,
                        topicChannels = topicChannels,
                        selectedTopicId = selectedTopicId,
                        onSelectTopic = { loadTopicChannels(it) },
                        beinRepair = beinRepair,
                        isLoading = loading,
                        errorText = errorText,
                        currentBaseUrl = baseUrl,
                        currentApiKey = apiKey,
                        onSaveConnection = { newUrl, newKey ->
                            baseUrl = newUrl
                            apiKey = newKey
                            apiClient.updateConnection(newUrl, newKey)
                            prefs.edit()
                                .putString("base_url", newUrl)
                                .putString("x_api_key", newKey)
                                .apply()
                            activeTab = MemiTab.HOME
                            loadBootstrap()
                        },
                        onRefresh = {
                            if (activeTab == MemiTab.TV || activeTab == MemiTab.RADIO) {
                                val list = if (activeTab == MemiTab.TV) tvTopics else radioTopics
                                list.firstOrNull { it.id == selectedTopicId }?.let { loadTopicChannels(it) }
                                    ?: loadBootstrap()
                            } else {
                                loadBootstrap()
                            }
                        },
                        onOpenChannel = { openChannel(it) }
                    )
                }
            }
        }
    }
}
