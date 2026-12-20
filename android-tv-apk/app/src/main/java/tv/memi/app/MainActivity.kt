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
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import tv.memi.app.data.ApiClient
import tv.memi.app.data.BeinRepairStatus
import tv.memi.app.data.ChannelItem
import tv.memi.app.data.StreamSourceItem
import tv.memi.app.data.TopicItem
import tv.memi.app.ui.HomeScreen
import tv.memi.app.ui.MemiTab
import tv.memi.app.ui.PlayerScreen
import tv.memi.app.ui.theme.MemiTheme

private fun loadFavorites(raw: String?): List<ChannelItem> {
    if (raw.isNullOrBlank()) return emptyList()
    return try {
        val arr = JSONArray(raw)
        val out = ArrayList<ChannelItem>(arr.length())
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val id = o.optString("id")
            if (id.isBlank()) continue
            out.add(
                ChannelItem(
                    id = id,
                    name = o.optString("name", id),
                    topicId = o.optString("topicId", "bein_sport"),
                    type = o.optString("type", "tv"),
                    logoUrl = o.optString("logoUrl", "")
                )
            )
        }
        out
    } catch (_: Exception) {
        emptyList()
    }
}

private fun serializeFavorites(list: List<ChannelItem>): String {
    val arr = JSONArray()
    list.forEach { ch ->
        arr.put(
            JSONObject()
                .put("id", ch.id)
                .put("name", ch.name)
                .put("topicId", ch.topicId)
                .put("type", ch.type)
                .put("logoUrl", ch.logoUrl)
        )
    }
    return arr.toString()
}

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
        val initialFavorites = loadFavorites(prefs.getString("favorites_json", null))

        val apiClient = ApiClient(initialBaseUrl, initialApiKey)

        setContent {
            MemiTheme {
                val scope = rememberCoroutineScope()
                var baseUrl by remember { mutableStateOf(initialBaseUrl) }
                var apiKey by remember { mutableStateOf(initialApiKey) }

                var siteName by remember { mutableStateOf("ميمي - MEMI TV") }
                var siteLogoUrl by remember { mutableStateOf("") }
                var activeTab by remember { mutableStateOf(if (apiKey.isBlank()) MemiTab.API else MemiTab.HOME) }
                var tvTopics by remember { mutableStateOf<List<TopicItem>>(emptyList()) }
                var radioTopics by remember { mutableStateOf<List<TopicItem>>(emptyList()) }
                var beinChannels by remember { mutableStateOf<List<ChannelItem>>(emptyList()) }
                var topicChannels by remember { mutableStateOf<List<ChannelItem>>(emptyList()) }
                var favoriteChannels by remember { mutableStateOf(initialFavorites) }
                var selectedTopicId by remember { mutableStateOf("") }
                var beinRepair by remember { mutableStateOf(BeinRepairStatus()) }

                var searchQuery by remember { mutableStateOf("") }
                var searchResults by remember { mutableStateOf<List<ChannelItem>?>(null) }
                var searching by remember { mutableStateOf(false) }

                var loading by remember { mutableStateOf(false) }
                var errorText by remember { mutableStateOf<String?>(null) }

                var activeChannel by remember { mutableStateOf<ChannelItem?>(null) }
                var activeSources by remember { mutableStateOf<List<StreamSourceItem>>(emptyList()) }
                var activeOfficialPlayerUrl by remember { mutableStateOf<String?>(null) }
                var loadingStreams by remember { mutableStateOf(false) }
                var playerError by remember { mutableStateOf<String?>(null) }

                fun toggleFavorite(channel: ChannelItem) {
                    val exists = favoriteChannels.any { it.id == channel.id }
                    val updated = if (exists) {
                        favoriteChannels.filterNot { it.id == channel.id }
                    } else {
                        listOf(channel) + favoriteChannels
                    }
                    favoriteChannels = updated
                    prefs.edit().putString("favorites_json", serializeFavorites(updated)).apply()
                }

                fun loadBootstrap() {
                    scope.launch {
                        loading = true
                        errorText = null
                        try {
                            val data = apiClient.fetchBootstrap()
                            siteName = data.siteName
                            if (data.logoUrl.isNotBlank()) {
                                siteLogoUrl = data.logoUrl
                            }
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
                    activeOfficialPlayerUrl = null
                    playerError = null
                    loadingStreams = true
                    scope.launch {
                        try {
                            val bundle = apiClient.fetchChannelStreams(channel.id, channel.type, refresh)
                            if (activeChannel?.id == channel.id) {
                                activeSources = bundle.sources
                                activeOfficialPlayerUrl = bundle.officialPlayerUrl
                                if (bundle.sources.isEmpty()) {
                                    playerError = "لم يتم العثور على سيرفرات صالحة حالياً"
                                }
                            }
                        } catch (e: Exception) {
                            if (activeChannel?.id == channel.id && activeSources.isEmpty()) {
                                playerError = e.message ?: "فشل جلب سيرفرات القناة"
                            }
                        } finally {
                            if (activeChannel?.id == channel.id) {
                                loadingStreams = false
                            }
                        }
                    }
                }

                // Debounced backend channel search
                LaunchedEffect(searchQuery) {
                    val trimmed = searchQuery.trim()
                    if (trimmed.isEmpty()) {
                        searchResults = null
                        searching = false
                        return@LaunchedEffect
                    }
                    searching = true
                    delay(320)
                    try {
                        searchResults = apiClient.searchChannels(trimmed)
                    } catch (_: Exception) {
                        val pool = (beinChannels + topicChannels + favoriteChannels).distinctBy { it.id }
                        searchResults = pool.filter { it.name.contains(trimmed, ignoreCase = true) }
                    } finally {
                        searching = false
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
                    activeOfficialPlayerUrl = null
                    playerError = null
                }

                val activePool = remember(activeTab, searchResults, beinChannels, topicChannels, favoriteChannels) {
                    when {
                        searchResults != null -> searchResults!!
                        activeTab == MemiTab.FAVORITES -> favoriteChannels
                        activeTab == MemiTab.TV || activeTab == MemiTab.RADIO -> topicChannels
                        else -> beinChannels
                    }
                }

                val favoriteIds = remember(favoriteChannels) {
                    favoriteChannels.mapTo(HashSet()) { it.id }
                }

                val currentCh = activeChannel
                if (currentCh != null) {
                    val currentIndex = activePool.indexOfFirst { it.id == currentCh.id }
                    val resolvedLogo = if (siteLogoUrl.startsWith("http")) {
                        siteLogoUrl
                    } else if (siteLogoUrl.startsWith("/")) {
                        "${baseUrl.trimEnd('/')}$siteLogoUrl"
                    } else {
                        "${baseUrl.trimEnd('/')}/assets/aistudio/file_00000000eea88210839f71284307351e_f7aa0987.png"
                    }
                    PlayerScreen(
                        channel = currentCh,
                        siteName = siteName,
                        siteLogoUrl = resolvedLogo,
                        sources = activeSources,
                        officialPlayerUrl = activeOfficialPlayerUrl,
                        loadingStreams = loadingStreams,
                        errorMessage = playerError,
                        isFavorite = favoriteIds.contains(currentCh.id),
                        hasPrevChannel = currentIndex > 0,
                        hasNextChannel = currentIndex >= 0 && currentIndex < activePool.lastIndex,
                        onPrevChannel = {
                            if (currentIndex > 0) openChannel(activePool[currentIndex - 1])
                        },
                        onNextChannel = {
                            if (currentIndex >= 0 && currentIndex < activePool.lastIndex) {
                                openChannel(activePool[currentIndex + 1])
                            }
                        },
                        onToggleFavorite = { toggleFavorite(currentCh) },
                        onBack = {
                            activeChannel = null
                            activeSources = emptyList()
                            activeOfficialPlayerUrl = null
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
                            searchQuery = ""
                            searchResults = null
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
                        favoriteChannels = favoriteChannels,
                        favoriteIds = favoriteIds,
                        selectedTopicId = selectedTopicId,
                        onSelectTopic = { loadTopicChannels(it) },
                        searchQuery = searchQuery,
                        onSearchQueryChange = { searchQuery = it },
                        searchResults = searchResults,
                        isSearching = searching,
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
                        onOpenChannel = { openChannel(it) },
                        onToggleFavorite = { toggleFavorite(it) }
                    )
                }
            }
        }
    }
}
