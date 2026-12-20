package tv.memi.app.ui

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.util.Base64
import android.view.ViewGroup
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.AspectRatio
import androidx.compose.material.icons.rounded.Fullscreen
import androidx.compose.material.icons.rounded.FullscreenExit
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.SkipNext
import androidx.compose.material.icons.rounded.SkipPrevious
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarBorder
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import coil.compose.AsyncImage
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.dash.DashMediaSource
import androidx.media3.exoplayer.drm.DefaultDrmSessionManager
import androidx.media3.exoplayer.drm.FrameworkMediaDrm
import androidx.media3.exoplayer.drm.LocalMediaDrmCallback
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.exoplayer.trackselection.AdaptiveTrackSelection
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import kotlinx.coroutines.delay
import tv.memi.app.data.ChannelItem
import tv.memi.app.data.StreamSourceItem
import tv.memi.app.ui.theme.MemiBorder
import tv.memi.app.ui.theme.MemiPrimary
import tv.memi.app.ui.theme.MemiSuccess
import tv.memi.app.ui.theme.MemiSurface
import tv.memi.app.ui.theme.MemiTextPrimary
import tv.memi.app.ui.theme.MemiTextSecondary

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

private fun hexToBytes(hex: String): ByteArray {
    val clean = hex.trim().replace("-", "")
    if (clean.length % 2 != 0) return ByteArray(0)
    return ByteArray(clean.length / 2) { idx ->
        clean.substring(idx * 2, idx * 2 + 2).toInt(16).toByte()
    }
}

private fun buildClearKeyJwkBytes(kidHex: String?, keyHex: String?): ByteArray? {
    if (kidHex.isNullOrBlank() || keyHex.isNullOrBlank()) return null
    val kidBytes = hexToBytes(kidHex)
    val keyBytes = hexToBytes(keyHex)
    if (kidBytes.isEmpty() || keyBytes.isEmpty()) return null
    val kidB64 = Base64.encodeToString(kidBytes, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
    val keyB64 = Base64.encodeToString(keyBytes, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
    val json = "{\"keys\":[{\"kty\":\"oct\",\"k\":\"$keyB64\",\"kid\":\"$kidB64\"}],\"type\":\"temporary\"}"
    return json.toByteArray(Charsets.UTF_8)
}

private fun pickNextIndependentServer(
    sources: List<StreamSourceItem>,
    currentIndex: Int,
    failedIndices: Set<Int>
): Int {
    val failedHosts = failedIndices
        .mapNotNull { sources.getOrNull(it)?.originHost?.lowercase()?.takeIf { h -> h.isNotBlank() } }
        .toSet()

    val independentIdx = sources.indices.firstOrNull { idx ->
        idx != currentIndex &&
            idx !in failedIndices &&
            sources[idx].healthy &&
            sources[idx].originHost.lowercase() !in failedHosts
    }
    if (independentIdx != null) return independentIdx

    val healthyIdx = sources.indices.firstOrNull { idx ->
        idx != currentIndex && idx !in failedIndices && sources[idx].healthy
    }
    if (healthyIdx != null) return healthyIdx

    return sources.indices.firstOrNull { idx -> idx != currentIndex && idx !in failedIndices } ?: -1
}

@androidx.annotation.OptIn(UnstableApi::class)
@Composable
fun PlayerScreen(
    channel: ChannelItem,
    siteName: String = "ميمي",
    siteLogoUrl: String = "",
    sources: List<StreamSourceItem>,
    officialPlayerUrl: String?,
    loadingStreams: Boolean,
    errorMessage: String?,
    isFavorite: Boolean,
    hasPrevChannel: Boolean,
    hasNextChannel: Boolean,
    onPrevChannel: () -> Unit,
    onNextChannel: () -> Unit,
    onToggleFavorite: () -> Unit,
    onBack: () -> Unit,
    onRetryFetch: () -> Unit
) {
    val context = LocalContext.current
    val view = LocalView.current

    var activeIndex by remember(sources) { mutableIntStateOf(0) }
    var selectedEngine by remember(sources) { mutableStateOf("auto") }
    var statusLabel by remember { mutableStateOf("جارٍ التشغيل التلقائي...") }
    var failedIndices by remember(sources) { mutableStateOf<Set<Int>>(emptySet()) }
    var liveResolutionText by remember { mutableStateOf("") }
    var resizeMode by remember { mutableIntStateOf(AspectRatioFrameLayout.RESIZE_MODE_FIT) }
    var isFullscreen by remember { mutableStateOf(false) }
    var showQuickOptions by remember { mutableStateOf(false) }
    var controlsVisible by remember { mutableStateOf(true) }
    var interactionTick by remember { mutableIntStateOf(0) }

    val activeSource = sources.getOrNull(activeIndex)
    val availableEngines = remember(activeSource, officialPlayerUrl) {
        val list = ArrayList<String>()
        list.add("auto")
        if (activeSource != null && activeSource.format.lowercase() !in setOf("iframe", "embed")) {
            list.add("exoplayer")
        }
        if (!officialPlayerUrl.isNullOrBlank()) {
            list.add("webplayer")
        }
        list.add("embed")
        list
    }

    val effectiveEngine = remember(selectedEngine, activeSource, officialPlayerUrl) {
        when (selectedEngine) {
            "exoplayer" -> if (activeSource?.format?.lowercase() !in setOf("iframe", "embed")) "exoplayer" else "embed"
            "webplayer" -> if (!officialPlayerUrl.isNullOrBlank()) "webplayer" else "embed"
            "embed" -> "embed"
            else -> when {
                activeSource == null -> "embed"
                activeSource.format.lowercase() in setOf("iframe", "embed") ->
                    if (!officialPlayerUrl.isNullOrBlank()) "webplayer" else "embed"
                else -> "exoplayer"
            }
        }
    }

    // Immersive Fullscreen Controller
    LaunchedEffect(isFullscreen) {
        val activity = context.findActivity() ?: return@LaunchedEffect
        val controller = WindowCompat.getInsetsController(activity.window, view)
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        if (isFullscreen) {
            controller.hide(WindowInsetsCompat.Type.systemBars())
        } else {
            controller.show(WindowInsetsCompat.Type.systemBars())
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            context.findActivity()?.let { activity ->
                WindowCompat.getInsetsController(activity.window, view)
                    .show(WindowInsetsCompat.Type.systemBars())
            }
        }
    }

    // Auto-hide HUD controls after inactivity
    LaunchedEffect(interactionTick, controlsVisible, showQuickOptions) {
        if (controlsVisible && !showQuickOptions) {
            delay(4200L)
            controlsVisible = false
        }
    }

    // Configure ExoPlayer with ABR & ClearKey DRM support
    val exoPlayer = remember(context) {
        val adaptiveFactory = AdaptiveTrackSelection.Factory(
            /* minDurationForQualityIncreaseMs = */ 2500,
            /* maxDurationForQualityDecreaseMs = */ 1600,
            /* minDurationToRetainAfterDiscardMs = */ 4500,
            /* bandwidthFraction = */ 0.78f
        )
        val trackSelector = DefaultTrackSelector(context, adaptiveFactory)
        val loadControl = DefaultLoadControl.Builder()
            .setBufferDurationsMs(
                /* minBufferMs = */ 1200,
                /* maxBufferMs = */ 18000,
                /* bufferForPlaybackMs = */ 400,
                /* bufferForPlaybackAfterRebufferMs = */ 850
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
                    Player.STATE_READY -> if (liveResolutionText.isNotBlank()) "مباشر · $liveResolutionText" else "بث مباشر"
                    Player.STATE_ENDED -> "انتهى البث"
                    else -> statusLabel
                }
            }

            override fun onVideoSizeChanged(videoSize: VideoSize) {
                if (videoSize.height > 0) {
                    liveResolutionText = when {
                        videoSize.height >= 2000 -> "4K"
                        videoSize.height >= 1000 -> "FHD"
                        videoSize.height >= 700 -> "HD"
                        else -> "${videoSize.height}p"
                    }
                    if (exoPlayer.playbackState == Player.STATE_READY) {
                        statusLabel = "مباشر · $liveResolutionText"
                    }
                }
            }

            override fun onPlayerError(error: PlaybackException) {
                val updatedFailed = failedIndices + activeIndex
                failedIndices = updatedFailed
                val nextIdx = pickNextIndependentServer(sources, activeIndex, updatedFailed)
                if (nextIdx >= 0) {
                    selectedEngine = "auto"
                    statusLabel = "تحويل تلقائي لأسرع سيرفر..."
                    activeIndex = nextIdx
                } else if (!officialPlayerUrl.isNullOrBlank() && effectiveEngine != "webplayer") {
                    selectedEngine = "webplayer"
                    statusLabel = "التبديل للمشغل الرسمي..."
                } else if (activeSource != null && effectiveEngine != "embed") {
                    selectedEngine = "embed"
                    statusLabel = "التبديل للمشغل الاحتياطي..."
                } else {
                    statusLabel = "تعذر التشغيل — اضغط تحديث"
                }
            }
        }
        exoPlayer.addListener(listener)
        onDispose {
            exoPlayer.removeListener(listener)
            exoPlayer.release()
        }
    }

    LaunchedEffect(activeSource, effectiveEngine) {
        if (activeSource == null) return@LaunchedEffect
        if (effectiveEngine != "exoplayer") {
            exoPlayer.stop()
            statusLabel = if (effectiveEngine == "webplayer") "المشغل الرسمي" else "مشغل الإطار"
            return@LaunchedEffect
        }

        val httpFactory = DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(5500)
            .setReadTimeoutMs(8000)
            .apply {
                val headers = HashMap<String, String>()
                activeSource.headers.forEach { (k, v) -> headers[k] = v }
                if (!activeSource.referer.isNullOrBlank()) {
                    headers["Referer"] = activeSource.referer
                }
                val ua = activeSource.userAgent ?: headers["User-Agent"]
                if (!ua.isNullOrBlank()) {
                    setUserAgent(ua)
                }
                if (headers.isNotEmpty()) {
                    setDefaultRequestProperties(headers)
                }
            }

        val jwkBytes = buildClearKeyJwkBytes(activeSource.kidHex, activeSource.keyHex)
        val drmSessionManager = if (jwkBytes != null) {
            try {
                DefaultDrmSessionManager.Builder()
                    .setUuidAndExoMediaDrmProvider(C.CLEARKEY_UUID, FrameworkMediaDrm.DEFAULT_PROVIDER)
                    .build(LocalMediaDrmCallback(jwkBytes))
            } catch (_: Exception) {
                null
            }
        } else {
            null
        }

        val mediaItem = MediaItem.Builder().setUri(activeSource.url).build()
        val formatLower = activeSource.format.lowercase()
        val mediaSource: MediaSource = when {
            formatLower == "hls" || ".m3u8" in activeSource.url.lowercase() -> {
                HlsMediaSource.Factory(httpFactory)
                    .setAllowChunklessPreparation(true)
                    .apply {
                        if (drmSessionManager != null) setDrmSessionManagerProvider { drmSessionManager }
                    }
                    .createMediaSource(mediaItem)
            }
            formatLower == "dash" || ".mpd" in activeSource.url.lowercase() -> {
                DashMediaSource.Factory(httpFactory)
                    .apply {
                        if (drmSessionManager != null) setDrmSessionManagerProvider { drmSessionManager }
                    }
                    .createMediaSource(mediaItem)
            }
            else -> {
                ProgressiveMediaSource.Factory(httpFactory).createMediaSource(mediaItem)
            }
        }

        exoPlayer.setMediaSource(mediaSource)
        exoPlayer.prepare()
        exoPlayer.playWhenReady = true
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null
            ) {
                controlsVisible = !controlsVisible
                interactionTick++
            }
    ) {
        // Core Video Stage
        Box(
            modifier = Modifier.fillMaxSize(),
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
                effectiveEngine == "webplayer" && !officialPlayerUrl.isNullOrBlank() -> {
                    EmbedWebPlayer(
                        url = officialPlayerUrl,
                        referer = activeSource.referer,
                        onTouchWake = {
                            controlsVisible = true
                            interactionTick++
                        }
                    )
                }
                effectiveEngine == "embed" -> {
                    EmbedWebPlayer(
                        url = activeSource.url,
                        referer = activeSource.referer,
                        onTouchWake = {
                            controlsVisible = true
                            interactionTick++
                        }
                    )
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
                                controllerAutoShow = false
                                controllerShowTimeoutMs = 4200
                                keepScreenOn = true
                                this.resizeMode = resizeMode
                                setShutterBackgroundColor(android.graphics.Color.BLACK)
                                setControllerVisibilityListener(
                                    PlayerView.ControllerVisibilityListener { visibility ->
                                        val isShown = visibility == android.view.View.VISIBLE
                                        controlsVisible = isShown
                                        if (isShown) interactionTick++
                                    }
                                )
                            }
                        },
                        update = { view ->
                            if (view.player !== exoPlayer) view.player = exoPlayer
                            if (view.resizeMode != resizeMode) view.resizeMode = resizeMode
                        }
                    )
                }
            }
        }

        // Always-Visible Top-Right Site Logo Watermark across ExoPlayer, WebPlayer, and Embed
        val screenWidthDp = LocalConfiguration.current.screenWidthDp
        val watermarkTopPadding = if (controlsVisible) 68.dp else 12.dp
        val logoHeightDp = if (screenWidthDp >= 600) 34.dp else 26.dp
        var logoImgFailed by remember(siteLogoUrl) { mutableStateOf(false) }

        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(top = watermarkTopPadding, end = 12.dp),
                contentAlignment = Alignment.TopEnd
            ) {
                Surface(
                    shape = RoundedCornerShape(8.dp),
                    color = Color(0x990B0D12),
                    border = BorderStroke(1.dp, Color(0x26FFFFFF))
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        if (siteLogoUrl.isNotBlank() && !logoImgFailed) {
                            AsyncImage(
                                model = siteLogoUrl,
                                contentDescription = siteName,
                                contentScale = ContentScale.Fit,
                                onError = { logoImgFailed = true },
                                modifier = Modifier
                                    .height(logoHeightDp)
                                    .clip(RoundedCornerShape(4.dp))
                            )
                        }
                        if (siteLogoUrl.isBlank() || logoImgFailed) {
                            Text(
                                text = siteName.ifBlank { "ميمي" },
                                color = Color.White.copy(alpha = 0.92f),
                                fontSize = if (screenWidthDp >= 600) 13.sp else 11.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }
            }
        }

        // Auto-Hide Top Overlay HUD
        AnimatedVisibility(
            visible = controlsVisible,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.align(Alignment.TopCenter)
        ) {
            Column(modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Color(0xCC0B0D12))
                        .padding(horizontal = 8.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.weight(1f)
                    ) {
                        IconButton(onClick = onBack) {
                            Icon(
                                imageVector = Icons.AutoMirrored.Rounded.ArrowBack,
                                contentDescription = "رجوع",
                                tint = MemiTextPrimary
                            )
                        }
                        if (hasPrevChannel) {
                            IconButton(onClick = onPrevChannel) {
                                Icon(
                                    imageVector = Icons.Rounded.SkipPrevious,
                                    contentDescription = "القناة السابقة",
                                    tint = MemiTextPrimary
                                )
                            }
                        }
                        if (hasNextChannel) {
                            IconButton(onClick = onNextChannel) {
                                Icon(
                                    imageVector = Icons.Rounded.SkipNext,
                                    contentDescription = "القناة التالية",
                                    tint = MemiTextPrimary
                                )
                            }
                        }
                        Spacer(Modifier.width(4.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = channel.name,
                                color = MemiTextPrimary,
                                fontWeight = FontWeight.Bold,
                                fontSize = 14.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = errorMessage ?: statusLabel,
                                color = if (errorMessage != null) Color(0xFFFCA5A5) else MemiSuccess,
                                fontSize = 11.sp,
                                maxLines = 1
                            )
                        }
                    }

                    Row(verticalAlignment = Alignment.CenterVertically) {
                        IconButton(onClick = {
                            onToggleFavorite()
                            interactionTick++
                        }) {
                            Icon(
                                imageVector = if (isFavorite) Icons.Rounded.Star else Icons.Rounded.StarBorder,
                                contentDescription = "المفضلة",
                                tint = if (isFavorite) Color(0xFFFBBF24) else MemiTextPrimary
                            )
                        }

                        if (effectiveEngine == "exoplayer") {
                            IconButton(onClick = {
                                resizeMode = when (resizeMode) {
                                    AspectRatioFrameLayout.RESIZE_MODE_FIT -> AspectRatioFrameLayout.RESIZE_MODE_FILL
                                    AspectRatioFrameLayout.RESIZE_MODE_FILL -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                                    else -> AspectRatioFrameLayout.RESIZE_MODE_FIT
                                }
                                interactionTick++
                            }) {
                                Icon(
                                    imageVector = Icons.Rounded.AspectRatio,
                                    contentDescription = "حجم الشاشة",
                                    tint = MemiTextPrimary
                                )
                            }
                        }

                        IconButton(onClick = {
                            showQuickOptions = !showQuickOptions
                            interactionTick++
                        }) {
                            Icon(
                                imageVector = Icons.Rounded.Tune,
                                contentDescription = "خيارات المشغل",
                                tint = if (showQuickOptions) MemiPrimary else MemiTextPrimary
                            )
                        }

                        IconButton(onClick = {
                            failedIndices = emptySet()
                            selectedEngine = "auto"
                            interactionTick++
                            onRetryFetch()
                        }) {
                            Icon(
                                imageVector = Icons.Rounded.Refresh,
                                contentDescription = "تحديث السيرفرات",
                                tint = MemiTextPrimary
                            )
                        }

                        IconButton(onClick = {
                            isFullscreen = !isFullscreen
                            interactionTick++
                        }) {
                            Icon(
                                imageVector = if (isFullscreen) Icons.Rounded.FullscreenExit else Icons.Rounded.Fullscreen,
                                contentDescription = "ملء الشاشة",
                                tint = MemiTextPrimary
                            )
                        }
                    }
                }

                // Tucked-away Engine Picker (only visible when user taps Options)
                if (showQuickOptions && activeSource != null) {
                    LazyRow(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(Color(0xE612151C))
                            .padding(vertical = 8.dp),
                        contentPadding = PaddingValues(horizontal = 12.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        items(availableEngines) { engine ->
                            val selected = engine == selectedEngine
                            val label = when (engine) {
                                "auto" -> "تلقائي (الأفضل)"
                                "exoplayer" -> "ExoPlayer"
                                "webplayer" -> "مشغل المصدر"
                                "embed" -> "إطار مضمّن"
                                else -> engine
                            }
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                color = if (selected) MemiPrimary else MemiSurface,
                                border = BorderStroke(1.dp, if (selected) MemiPrimary else MemiBorder),
                                modifier = Modifier
                                    .focusable()
                                    .clickable {
                                        selectedEngine = engine
                                        interactionTick++
                                    }
                            ) {
                                Text(
                                    text = label,
                                    color = if (selected) Color.White else MemiTextPrimary,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Medium,
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp)
                                )
                            }
                        }
                    }
                }
            }
        }

        // Auto-Hide Clean Bottom Server Switcher (numbered سيرفر 1, سيرفر 2 without debug clutter)
        AnimatedVisibility(
            visible = controlsVisible && sources.isNotEmpty(),
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.align(Alignment.BottomCenter)
        ) {
            LazyRow(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Color(0xCC0B0D12))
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
                                interactionTick++
                            }
                    ) {
                        Text(
                            text = "سيرفر ${idx + 1}",
                            color = if (selected) Color.White else MemiTextPrimary,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp)
                        )
                    }
                }
            }
        }
    }
}

@SuppressLint("SetJavaScriptEnabled", "ClickableViewAccessibility")
@Composable
private fun EmbedWebPlayer(
    url: String,
    referer: String? = null,
    onTouchWake: () -> Unit = {}
) {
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
                setOnTouchListener { _, event ->
                    if (event.action == android.view.MotionEvent.ACTION_DOWN) {
                        onTouchWake()
                    }
                    false
                }
                settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    mediaPlaybackRequiresUserGesture = false
                    mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                    loadWithOverviewMode = true
                    useWideViewPort = true
                }
                if (!referer.isNullOrBlank()) {
                    loadUrl(url, mapOf("Referer" to referer))
                } else {
                    loadUrl(url)
                }
            }
        },
        update = { webView ->
            if (webView.url != url) {
                if (!referer.isNullOrBlank()) {
                    webView.loadUrl(url, mapOf("Referer" to referer))
                } else {
                    webView.loadUrl(url)
                }
            }
        }
    )
}
