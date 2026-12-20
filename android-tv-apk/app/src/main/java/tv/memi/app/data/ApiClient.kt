package tv.memi.app.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

class ApiClient(
    private var baseUrl: String,
    private var apiKey: String
) {
    private val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .writeTimeout(10, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    fun updateConnection(newBaseUrl: String, newApiKey: String) {
        baseUrl = newBaseUrl.trim().trimEnd('/')
        apiKey = newApiKey.trim()
    }

    fun currentBaseUrl(): String = baseUrl
    fun currentApiKey(): String = apiKey

    private suspend fun getJson(path: String): JSONObject = withContext(Dispatchers.IO) {
        if (baseUrl.isBlank()) throw IOException("يرجى ضبط عنوان الخادم (APP_URL)")
        if (apiKey.isBlank()) throw IOException("يرجى إدخال كود X-API-Key من لوحة التحكم")

        val url = "${baseUrl.trimEnd('/')}$path"
        val request = Request.Builder()
            .url(url)
            .header("X-API-Key", apiKey)
            .header("Accept", "application/json")
            .get()
            .build()

        http.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (response.code == 401 || response.code == 403) {
                throw IOException("كود X-API-Key غير صحيح أو منتهي — تحقق منه داخل لوحة التحكم /meme")
            }
            if (!response.isSuccessful) {
                throw IOException("فشل الاتصال بالخادم (HTTP ${response.code})")
            }
            JSONObject(body.ifBlank { "{}" })
        }
    }

    suspend fun fetchBootstrap(): BootstrapData {
        val json = getJson("/api/v1/android/bootstrap")
        val app = json.optJSONObject("app") ?: JSONObject()
        val repairObj = json.optJSONObject("beinRepair") ?: JSONObject()

        return BootstrapData(
            siteName = app.optString("siteName", "ميمي - MEMI TV"),
            fgCode = app.optString("fgCode", "232425"),
            logoUrl = app.optString("logoUrl", ""),
            tvTopics = parseTopics(json.optJSONArray("tvTopics"), "tv"),
            radioTopics = parseTopics(json.optJSONArray("radioTopics"), "radio"),
            beinChannels = parseChannels(json.optJSONArray("beinChannels"), "bein_sport", "tv"),
            beinRepair = BeinRepairStatus(
                totalChannels = repairObj.optInt("totalChannels", 0),
                readyChannels = repairObj.optInt("readyChannels", 0),
                repairedServersTotal = repairObj.optInt("repairedServersTotal", 0),
                avgFastestLatencyMs = repairObj.optInt("avgFastestLatencyMs", 0),
                lastRunAt = repairObj.optString("lastRunAt").takeIf { it.isNotBlank() && it != "null" }
            )
        )
    }

    suspend fun fetchBeinChannels(refresh: Boolean = false): List<ChannelItem> {
        val q = if (refresh) "?refresh=1" else ""
        val json = getJson("/api/v1/android/bein$q")
        return parseChannels(json.optJSONArray("channels"), "bein_sport", "tv")
    }

    suspend fun fetchChannelsByTopic(topicId: String, type: String = "tv"): List<ChannelItem> {
        val encoded = URLEncoder.encode(topicId, "UTF-8")
        val encodedType = URLEncoder.encode(type, "UTF-8")
        val json = getJson("/api/v1/android/channels?topic=$encoded&type=$encodedType")
        return parseChannels(json.optJSONArray("channels"), topicId, type)
    }

    suspend fun searchChannels(query: String): List<ChannelItem> {
        val encoded = URLEncoder.encode(query.trim(), "UTF-8")
        val json = getJson("/api/v1/android/search?q=$encoded")
        return parseChannels(json.optJSONArray("channels"), "search", "tv")
    }

    suspend fun fetchChannelStreams(
        channelId: String,
        type: String = "tv",
        refresh: Boolean = false
    ): ChannelStreamsBundle {
        val encodedId = URLEncoder.encode(channelId, "UTF-8")
        val encodedType = URLEncoder.encode(type, "UTF-8")
        val refreshFlag = if (refresh) "&refresh=1" else ""
        val json = getJson("/api/v1/android/channel/$encodedId/streams?type=$encodedType$refreshFlag")
        val sources = parseSources(json.optJSONArray("sources"))
        val recommended = json.optString("recommendedEngine", "auto")
        val officialPlayerUrl = json.optString("officialPlayerUrl")
            .takeIf { it.isNotBlank() && it != "null" }

        // Sort fastest healthy servers first, promoting independent hosts and direct adaptive streams
        val sorted = sources.sortedWith(
            compareByDescending<StreamSourceItem> { it.healthy }
                .thenByDescending { it.isIndependentHost }
                .thenBy { formatPriority(it.format) }
                .thenBy { if (it.latencyMs > 0) it.latencyMs else Int.MAX_VALUE }
        )
        return ChannelStreamsBundle(
            channelId = channelId,
            recommendedEngine = recommended,
            officialPlayerUrl = officialPlayerUrl,
            sources = sorted
        )
    }

    private fun formatPriority(format: String): Int = when (format.lowercase()) {
        "hls" -> 0
        "audio" -> 1
        "dash" -> 2
        "iframe", "embed" -> 3
        else -> 4
    }

    private fun parseTopics(arr: JSONArray?, defaultType: String): List<TopicItem> {
        if (arr == null) return emptyList()
        val list = ArrayList<TopicItem>(arr.length())
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            val id = obj.optString("id")
            if (id.isBlank() || id == "live_matches") continue
            list.add(
                TopicItem(
                    id = id,
                    name = obj.optString("name", id),
                    type = obj.optString("type", defaultType),
                    iconUrl = obj.optString("iconUrl", "")
                )
            )
        }
        return list
    }

    private fun parseChannels(arr: JSONArray?, defaultTopic: String, defaultType: String): List<ChannelItem> {
        if (arr == null) return emptyList()
        val list = ArrayList<ChannelItem>(arr.length())
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            val id = obj.optString("id")
            if (id.isBlank()) continue
            list.add(
                ChannelItem(
                    id = id,
                    name = obj.optString("name", id),
                    topicId = obj.optString("topicId", defaultTopic),
                    type = obj.optString("type", defaultType),
                    logoUrl = obj.optString("logoUrl", obj.optString("logo", "")),
                    preferredEngine = obj.optString("preferredEngine", "auto"),
                    sources = parseSources(obj.optJSONArray("sources"))
                )
            )
        }
        return list
    }

    private fun parseSources(arr: JSONArray?): List<StreamSourceItem> {
        if (arr == null) return emptyList()
        val list = ArrayList<StreamSourceItem>(arr.length())
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            val url = obj.optString("url")
            if (url.isBlank()) continue
            val id = obj.optString("id", "srv_$i")
            val headersObj = obj.optJSONObject("headers")
            val headerMap = LinkedHashMap<String, String>()
            if (headersObj != null) {
                val keys = headersObj.keys()
                while (keys.hasNext()) {
                    val key = keys.next()
                    val valStr = headersObj.optString(key)
                    if (key.isNotBlank() && valStr.isNotBlank() && valStr != "null") {
                        headerMap[key] = valStr
                    }
                }
            }
            val drm = obj.optJSONObject("drm")
            val enginesArr = obj.optJSONArray("compatibleEngines")
            val enginesList = ArrayList<String>()
            if (enginesArr != null) {
                for (j in 0 until enginesArr.length()) {
                    val eng = enginesArr.optString(j)
                    if (eng.isNotBlank()) enginesList.add(eng)
                }
            }
            list.add(
                StreamSourceItem(
                    id = id,
                    label = obj.optString("label", "سيرفر ${i + 1}"),
                    url = url,
                    format = obj.optString("format", inferFormat(url)),
                    qualityTag = obj.optString("qualityTag", "HD"),
                    latencyMs = obj.optInt("latencyMs", 0),
                    healthy = obj.optBoolean("healthy", obj.optBoolean("probeHealthy", true)),
                    referer = obj.optString("referer").takeIf { it.isNotBlank() && it != "null" }
                        ?: headersObj?.optString("Referer")?.takeIf { it.isNotBlank() },
                    userAgent = obj.optString("userAgent").takeIf { it.isNotBlank() && it != "null" }
                        ?: headersObj?.optString("User-Agent")?.takeIf { it.isNotBlank() },
                    headers = headerMap,
                    kidHex = drm?.optString("kidHex")?.takeIf { it.isNotBlank() && it != "null" },
                    keyHex = drm?.optString("keyHex")?.takeIf { it.isNotBlank() && it != "null" },
                    originHost = obj.optString("originHost", ""),
                    isIndependentHost = obj.optBoolean("isIndependentHost", true),
                    compatibleEngines = enginesList,
                    recommendedEngine = obj.optString("recommendedEngine").takeIf { it.isNotBlank() && it != "null" }
                )
            )
        }
        return list
    }

    private fun inferFormat(url: String): String {
        val lower = url.lowercase()
        return when {
            ".m3u8" in lower -> "hls"
            ".mpd" in lower -> "dash"
            ".mp3" in lower || ".aac" in lower -> "audio"
            ".html" in lower || ".htm" in lower || ".php" in lower || "/pages/" in lower -> "iframe"
            else -> "hls"
        }
    }
}
