package tv.memi.app.ui

import android.annotation.SuppressLint
import android.view.ViewGroup
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.dash.DashMediaSource
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.exoplayer.trackselection.AdaptiveTrackSelection
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.ui.PlayerView
import tv.memi.app.data.ChannelItem
import tv.memi.app.data.StreamSourceItem
import tv.memi.app.ui.theme.MemiBackground
import tv.memi.app.ui.theme.MemiBorder
import tv.memi.app.ui.theme.MemiPrimary
import tv.memi.app.ui.theme.MemiSuccess
import tv.memi.app.ui.theme.MemiSurface
import tv.memi.app.ui.theme.MemiTextPrimary
import tv.memi.app.ui.theme.MemiTextSecondary

private fun pickNextIndependentServer(
    sources: List<StreamSourceItem>,
    currentIndex: Int,
    failedIndices: Set<Int>
): Int {
    val failedHosts = failedIndices
        .mapNotNull { sources.getOrNull(it)?.originHost?.lowercase()?.takeIf { h -> h.isNotBlank() } }
        .toSet()

    // 1. Prefer healthy untried server on a completely independent host
    val independentIdx = sources.indices.firstOrNull { idx ->
        idx != currentIndex &&
            idx !in failedIndices &&
            sources[idx].healthy &&
            sources[idx].originHost.lowercase() !in failedHosts
    }
    if (independentIdx != null) return independentIdx

    // 2. Any untried healthy server
    val healthyIdx = sources.indices.firstOrNull { idx ->
        idx != currentIndex && idx !in failedIndices && sources[idx].healthy
    }
    if (healthyIdx != null) return healthyIdx

    // 3. Any remaining untried server
    return sources.indices.firstOrNull { idx -> idx != currentIndex && idx !in failedIndices } ?: -1
}

@androidx.annotation.OptIn(UnstableApi::class)
@Composable
fun PlayerScreen(
    channel: ChannelItem,
    sources: List<StreamSourceItem>,
    loadingStreams: Boolean,
    errorMessage: String?,
    onBack: () -> Unit,
    onRetryFetch: () -> Unit
) {
    val context = LocalContext.current
    var activeIndex by remember(sources) { mutableIntStateOf(0) }
    var selectedEngine by remember(sources) { mutableStateOf("auto") }
    var statusLabel by remember { mutableStateOf("جارٍ اختيار أسرع سيرفر مستقل...") }
    var failedIndices by remember(sources) { mutableStateOf<Set<Int>>(emptySet()) }
    var liveResolutionText by remember { mutableStateOf("") }

    val activeSource = sources.getOrNull(activeIndex)
    val availableEngines = remember(activeSource) {
        val list = ArrayList<String>()
        list.add("auto")
        if (activeSource != null) {
            if (activeSource.format.lowercase() !in setOf("iframe", "embed")) {
                list.add("exoplayer")
            }
            list.add("embed")
        }
        list
    }
    val useEmbedMode = selectedEngine == "embed" ||
        (selectedEngine == "auto" && activeSource?.format?.lowercase() in setOf("iframe", "embed"))

    // Configure ExoPlayer with seamless low-to-high adaptive quality ramp-up (zero interruption)
    val exoPlayer = remember(context) {
        val adaptiveFactory = AdaptiveTrackSelection.Factory(
            /* minDurationForQualityIncreaseMs = */ 2800,
            /* maxDurationForQualityDecreaseMs = */ 1800,
            /* minDurationToRetainAfterDiscardMs = */ 5000,
            /* bandwidthFraction = */ 0.75f
        )
        val trackSelector = DefaultTrackSelector(context, adaptiveFactory)
        val loadControl = DefaultLoadControl.Builder()
            .setBufferDurationsMs(
                /* minBufferMs = */ 1500,
                /* maxBufferMs = */ 18000,
                /* bufferForPlaybackMs = */ 450,
                /* bufferForPlaybackAfterRebufferMs = */ 900
            )
            .build()
        ExoPlayer.Builder(context)
            .setTrackSelector(trackSelector)
            .setLoadControl(loadControl)
            .build().apply {
                playWhenReady = true
            }
    }

    DisposableEffect(exoPlayer) {
        val listener = object : Player.Listener {
            override fun onPlaybackStateChanged(playbackState: Int) {
                statusLabel = when (playbackState) {
                    Player.STATE_BUFFERING -> "جارٍ التحميل السريع..."
                    Player.STATE_READY -> if (liveResolutionText.isNotBlank()) "مباشر · $liveResolutionText (ABR تلقائي)" else "بث مباشر مستقر (ABR تلقائي)"
                    Player.STATE_ENDED -> "انتهى البث"
                    else -> statusLabel
                }
            }

            override fun onVideoSizeChanged(videoSize: VideoSize) {
                if (videoSize.height > 0) {
                    liveResolutionText = when {
                        videoSize.height >= 2000 -> "4K ${videoSize.height}p"
                        videoSize.height >= 1000 -> "FHD ${videoSize.height}p"
                        videoSize.height >= 700 -> "HD ${videoSize.height}p"
                        else -> "${videoSize.height}p"
                    }
                    if (exoPlayer.playbackState == Player.STATE_READY) {
                        statusLabel = "مباشر · $liveResolutionText (تدرّج تلقائي)"
                    }
                }
            }

            override fun onPlayerError(error: PlaybackException) {
                // Jump immediately to fastest healthy INDEPENDENT server
                val updatedFailed = failedIndices + activeIndex
                failedIndices = updatedFailed
                val nextIdx = pickNextIndependentServer(sources, activeIndex, updatedFailed)
                if (nextIdx >= 0) {
                    selectedEngine = "auto"
                    statusLabel = "تعثر السيرفر — تحويل تلقائي لسيرفر مستقل أسرع..."
                    activeIndex = nextIdx
                } else if (activeSource != null && activeSource.format.lowercase() !in setOf("iframe", "embed")) {
                    // Last-resort engine fallback inside same server
                    selectedEngine = "embed"
                    statusLabel = "التبديل لمشغل الإطار الاحتياطي..."
                } else {
                    statusLabel = "تعذر تشغيل السيرفرات الحالية — اضغط إعادة المحاولة"
                }
            }
        }
        exoPlayer.addListener(listener)
        onDispose {
            exoPlayer.removeListener(listener)
            exoPlayer.release()
        }
    }

    LaunchedEffect(activeSource, useEmbedMode) {
        if (activeSource == null) return@LaunchedEffect
        if (useEmbedMode) {
            exoPlayer.stop()
            statusLabel = "مشغل الإطار الرسمي"
            return@LaunchedEffect
        }

        val httpFactory = DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(5500)
            .setReadTimeoutMs(8000)
            .apply {
                if (!activeSource.userAgent.isNullOrBlank()) {
                    setUserAgent(activeSource.userAgent)
                }
                val headers = HashMap<String, String>()
                if (!activeSource.referer.isNullOrBlank()) {
                    headers["Referer"] = activeSource.referer
                }
                if (headers.isNotEmpty()) {
                    setDefaultRequestProperties(headers)
                }
            }

        val mediaItemBuilder = MediaItem.Builder().setUri(activeSource.url)
        val formatLower = activeSource.format.lowercase()
        val mediaSource: MediaSource = when {
            formatLower == "hls" || ".m3u8" in activeSource.url.lowercase() -> {
                HlsMediaSource.Factory(httpFactory)
                    .setAllowChunklessPreparation(true)
                    .createMediaSource(mediaItemBuilder.build())
            }
            formatLower == "dash" || ".mpd" in activeSource.url.lowercase() -> {
                DashMediaSource.Factory(httpFactory)
                    .createMediaSource(mediaItemBuilder.build())
            }
            else -> {
                ProgressiveMediaSource.Factory(httpFactory)
                    .createMediaSource(mediaItemBuilder.build())
            }
        }

        exoPlayer.setMediaSource(mediaSource)
        exoPlayer.prepare()
        exoPlayer.playWhenReady = true
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
    ) {
        // Integrated Top Bar (No watermark logos)
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(MemiSurface)
                .padding(horizontal = 8.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                IconButton(onClick = onBack) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Rounded.ArrowBack,
                        contentDescription = "رجوع",
                        tint = MemiTextPrimary
                    )
                }
                Column {
                    Text(
                        text = channel.name,
                        color = MemiTextPrimary,
                        fontWeight = FontWeight.Bold,
                        fontSize = 14.sp,
                        maxLines = 1
                    )
                    Text(
                        text = errorMessage ?: statusLabel,
                        color = if (errorMessage != null) Color(0xFFFCA5A5) else MemiSuccess,
                        fontSize = 11.sp,
                        maxLines = 1
                    )
                }
            }
            IconButton(onClick = {
                failedIndices = emptySet()
                selectedEngine = "auto"
                onRetryFetch()
            }) {
                Icon(
                    imageVector = Icons.Rounded.Refresh,
                    contentDescription = "إعادة جلب السيرفرات",
                    tint = MemiTextPrimary
                )
            }
        }

        // Video Stage
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .background(Color.Black),
            contentAlignment = Alignment.Center
        ) {
            when {
                loadingStreams && sources.isEmpty() -> {
                    CircularProgressIndicator(color = MemiPrimary)
                }
                activeSource == null -> {
                    Text(
                        text = errorMessage ?: "لا توجد سيرفرات متاحة حالياً لهذه القناة",
                        color = MemiTextSecondary,
                        fontSize = 13.sp
                    )
                }
                useEmbedMode -> {
                    EmbedWebPlayer(url = activeSource.url)
                }
                else -> {
                    AndroidView(
                        modifier = Modifier.fillMaxSize(),
                        factory = { ctx ->
                            PlayerView(ctx).apply {
                                layoutParams = ViewGroup.LayoutParams(
                                    ViewGroup.LayoutParams.MATCH_PARENT,
                                    ViewGroup.LayoutParams.MATCH_PARENT
                                )
                                player = exoPlayer
                                useController = true
                                controllerAutoShow = true
                                keepScreenOn = true
                                resizeMode = androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_FIT
                                setShutterBackgroundColor(android.graphics.Color.BLACK)
                            }
                        },
                        update = { view ->
                            if (view.player !== exoPlayer) {
                                view.player = exoPlayer
                            }
                        }
                    )
                }
            }
        }

        // Working Engine Switcher Bar
        if (activeSource != null) {
            LazyRow(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(MemiSurface)
                    .padding(vertical = 6.dp),
                contentPadding = PaddingValues(horizontal = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(availableEngines) { engine ->
                    val selected = engine == selectedEngine
                    val label = when (engine) {
                        "auto" -> "تلقائي (الأسرع)"
                        "exoplayer" -> "ExoPlayer ABR"
                        "embed" -> "إطار مضمّن"
                        else -> engine
                    }
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = if (selected) MemiPrimary else MemiBackground,
                        border = BorderStroke(1.dp, if (selected) MemiPrimary else MemiBorder),
                        modifier = Modifier
                            .focusable()
                            .clickable { selectedEngine = engine }
                    ) {
                        Text(
                            text = label,
                            color = if (selected) Color.White else MemiTextPrimary,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                        )
                    }
                }
            }
        }

        // Independent Multi-Server Switcher Bar
        if (sources.isNotEmpty()) {
            LazyRow(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(MemiBackground)
                    .padding(vertical = 8.dp),
                contentPadding = PaddingValues(horizontal = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                itemsIndexed(sources, key = { idx, s -> "${s.id}_$idx" }) { idx, source ->
                    val selected = idx == activeIndex
                    Surface(
                        shape = RoundedCornerShape(8.dp),
                        color = if (selected) MemiPrimary else MemiSurface,
                        border = BorderStroke(1.dp, if (selected) MemiPrimary else MemiBorder),
                        modifier = Modifier
                            .focusable()
                            .clickable {
                                failedIndices = emptySet()
                                selectedEngine = "auto"
                                activeIndex = idx
                            }
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = source.label,
                                color = if (selected) Color.White else MemiTextPrimary,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                            if (source.isIndependentHost) {
                                Text(
                                    text = "مستقل",
                                    color = if (selected) Color(0xFFBBF7D0) else MemiSuccess,
                                    fontSize = 10.sp
                                )
                            }
                            Text(
                                text = if (source.latencyMs > 0) "${source.latencyMs}ms" else source.qualityTag,
                                color = if (selected) Color(0xFFDCEAFE) else MemiTextSecondary,
                                fontSize = 10.sp
                            )
                        }
                    }
                }
            }
        }
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun EmbedWebPlayer(url: String) {
    AndroidView(
        modifier = Modifier.fillMaxSize(),
        factory = { ctx ->
            WebView(ctx).apply {
                layoutParams = ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
                setBackgroundColor(android.graphics.Color.BLACK)
                webChromeClient = WebChromeClient()
                webViewClient = WebViewClient()
                settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    mediaPlaybackRequiresUserGesture = false
                    mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                    loadWithOverviewMode = true
                    useWideViewPort = true
                }
                loadUrl(url)
            }
        },
        update = { webView ->
            if (webView.url != url) {
                webView.loadUrl(url)
            }
        }
    )
}
