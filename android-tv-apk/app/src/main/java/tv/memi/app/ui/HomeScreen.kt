package tv.memi.app.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.LiveTv
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Radio
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.SportsSoccer
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarBorder
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import tv.memi.app.data.BeinRepairStatus
import tv.memi.app.data.ChannelItem
import tv.memi.app.data.TopicItem
import tv.memi.app.ui.theme.MemiBackground
import tv.memi.app.ui.theme.MemiBorder
import tv.memi.app.ui.theme.MemiPrimary
import tv.memi.app.ui.theme.MemiSuccess
import tv.memi.app.ui.theme.MemiSurface
import tv.memi.app.ui.theme.MemiSurfaceVariant
import tv.memi.app.ui.theme.MemiTextPrimary
import tv.memi.app.ui.theme.MemiTextSecondary

enum class MemiTab(val label: String) {
    HOME("الرئيسية"),
    BEIN("beIN"),
    TV("القنوات"),
    RADIO("الإذاعة"),
    FAVORITES("المفضلة"),
    API("الربط")
}

private val PRIMARY_TABS = listOf(
    MemiTab.HOME,
    MemiTab.BEIN,
    MemiTab.TV,
    MemiTab.RADIO,
    MemiTab.FAVORITES
)

@Composable
fun HomeScreen(
    siteName: String,
    activeTab: MemiTab,
    onSelectTab: (MemiTab) -> Unit,
    tvTopics: List<TopicItem>,
    radioTopics: List<TopicItem>,
    beinChannels: List<ChannelItem>,
    topicChannels: List<ChannelItem>,
    favoriteChannels: List<ChannelItem>,
    favoriteIds: Set<String>,
    selectedTopicId: String,
    onSelectTopic: (TopicItem) -> Unit,
    searchQuery: String,
    onSearchQueryChange: (String) -> Unit,
    searchResults: List<ChannelItem>?,
    isSearching: Boolean,
    beinRepair: BeinRepairStatus,
    isLoading: Boolean,
    errorText: String?,
    currentBaseUrl: String,
    currentApiKey: String,
    onSaveConnection: (String, String) -> Unit,
    onRefresh: () -> Unit,
    onOpenChannel: (ChannelItem) -> Unit,
    onToggleFavorite: (ChannelItem) -> Unit
) {
    val screenWidthDp = LocalConfiguration.current.screenWidthDp
    val isLargeScreen = screenWidthDp >= 720
    var showSearchBar by remember { mutableStateOf(false) }

    val bodyContent: @Composable (Modifier) -> Unit = { mod ->
        Column(
            modifier = mod
                .fillMaxSize()
                .background(MemiBackground)
                .padding(horizontal = 16.dp, vertical = 12.dp)
        ) {
            // Crisp Material 3 Top App Bar (zero telemetry/debug noise)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = siteName,
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold,
                        color = MemiTextPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    if (beinRepair.readyChannels > 0) {
                        Text(
                            text = "البث المباشر جاهز",
                            fontSize = 11.sp,
                            color = MemiSuccess
                        )
                    }
                }

                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconButton(onClick = {
                        showSearchBar = !showSearchBar
                        if (!showSearchBar && searchQuery.isNotEmpty()) {
                            onSearchQueryChange("")
                        }
                    }) {
                        Icon(
                            imageVector = if (showSearchBar) Icons.Rounded.Close else Icons.Rounded.Search,
                            contentDescription = "بحث",
                            tint = if (showSearchBar) MemiPrimary else MemiTextPrimary
                        )
                    }

                    IconButton(onClick = { onSelectTab(MemiTab.API) }) {
                        Icon(
                            imageVector = Icons.Rounded.Settings,
                            contentDescription = "إعدادات الربط",
                            tint = if (activeTab == MemiTab.API) MemiPrimary else MemiTextPrimary
                        )
                    }

                    IconButton(onClick = onRefresh) {
                        Icon(
                            imageVector = Icons.Rounded.Refresh,
                            contentDescription = "تحديث",
                            tint = MemiTextPrimary
                        )
                    }
                }
            }

            if (showSearchBar || searchQuery.isNotBlank()) {
                OutlinedTextField(
                    value = searchQuery,
                    onValueChange = onSearchQueryChange,
                    placeholder = { Text("ابحث عن قناة beIN أو أي قناة...") },
                    leadingIcon = { Icon(Icons.Rounded.Search, contentDescription = null) },
                    trailingIcon = {
                        if (searchQuery.isNotEmpty()) {
                            IconButton(onClick = { onSearchQueryChange("") }) {
                                Icon(Icons.Rounded.Close, contentDescription = "مسح")
                            }
                        }
                    },
                    singleLine = true,
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(bottom = 12.dp)
                )
            }

            if (!errorText.isNullOrBlank()) {
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = Color(0x28EF4444),
                    border = BorderStroke(1.dp, Color(0x55EF4444)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(bottom = 12.dp)
                ) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            text = errorText,
                            color = Color(0xFFFCA5A5),
                            fontSize = 12.sp,
                            modifier = Modifier.weight(1f)
                        )
                        Spacer(Modifier.width(8.dp))
                        OutlinedButton(onClick = { onSelectTab(MemiTab.API) }) {
                            Text("ضبط API", fontSize = 11.sp)
                        }
                    }
                }
            }

            if (searchResults != null) {
                Text(
                    text = if (isSearching) "جارٍ البحث..." else "نتائج البحث (${searchResults.size})",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = MemiTextPrimary,
                    modifier = Modifier.padding(bottom = 8.dp)
                )
                if (isSearching && searchResults.isEmpty()) {
                    CenteredLoader()
                } else if (searchResults.isEmpty()) {
                    EmptyStateBox("لا توجد قنوات مطابقة لبحثك")
                } else {
                    ChannelGrid(
                        channels = searchResults,
                        isLargeScreen = isLargeScreen,
                        favoriteIds = favoriteIds,
                        onOpenChannel = onOpenChannel,
                        onToggleFavorite = onToggleFavorite,
                        modifier = Modifier.weight(1f)
                    )
                }
            } else when (activeTab) {
                MemiTab.API -> ApiConfigView(
                    initialBaseUrl = currentBaseUrl,
                    initialApiKey = currentApiKey,
                    onSave = onSaveConnection
                )

                MemiTab.HOME -> {
                    val featured = beinChannels.firstOrNull()
                    if (featured != null) {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = MemiSurface,
                            border = BorderStroke(1.dp, MemiBorder),
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(bottom = 14.dp)
                        ) {
                            Row(
                                modifier = Modifier.padding(16.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Column(
                                    modifier = Modifier.weight(1f),
                                    verticalArrangement = Arrangement.spacedBy(4.dp)
                                ) {
                                    Text(
                                        text = "بث مباشر فوري",
                                        color = MemiPrimary,
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                    Text(
                                        text = featured.name,
                                        color = MemiTextPrimary,
                                        fontSize = 16.sp,
                                        fontWeight = FontWeight.Bold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text = "اختيار تلقائي لأسرع سيرفر وأنسب مشغل",
                                        color = MemiTextSecondary,
                                        fontSize = 12.sp
                                    )
                                }
                                Spacer(Modifier.width(12.dp))
                                Button(
                                    onClick = { onOpenChannel(featured) },
                                    colors = ButtonDefaults.buttonColors(containerColor = MemiPrimary),
                                    shape = RoundedCornerShape(10.dp)
                                ) {
                                    Icon(
                                        imageVector = Icons.Rounded.PlayArrow,
                                        contentDescription = null,
                                        modifier = Modifier.size(18.dp)
                                    )
                                    Spacer(Modifier.width(4.dp))
                                    Text("تشغيل", color = Color.White, fontWeight = FontWeight.SemiBold)
                                }
                            }
                        }
                    }

                    Text(
                        text = "باقة beIN Sports المباشرة",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = MemiTextPrimary,
                        modifier = Modifier.padding(bottom = 8.dp)
                    )
                    if (isLoading && beinChannels.isEmpty()) {
                        CenteredLoader()
                    } else if (beinChannels.isEmpty()) {
                        EmptyStateBox("لا توجد قنوات متاحة حالياً")
                    } else {
                        ChannelGrid(
                            channels = beinChannels,
                            isLargeScreen = isLargeScreen,
                            favoriteIds = favoriteIds,
                            onOpenChannel = onOpenChannel,
                            onToggleFavorite = onToggleFavorite,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }

                MemiTab.BEIN -> {
                    Text(
                        text = "قنوات beIN Sports",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = MemiTextPrimary,
                        modifier = Modifier.padding(bottom = 8.dp)
                    )
                    if (isLoading && beinChannels.isEmpty()) {
                        CenteredLoader()
                    } else {
                        ChannelGrid(
                            channels = beinChannels,
                            isLargeScreen = isLargeScreen,
                            favoriteIds = favoriteIds,
                            onOpenChannel = onOpenChannel,
                            onToggleFavorite = onToggleFavorite,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }

                MemiTab.FAVORITES -> {
                    Text(
                        text = "القنوات المفضلة",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = MemiTextPrimary,
                        modifier = Modifier.padding(bottom = 8.dp)
                    )
                    if (favoriteChannels.isEmpty()) {
                        EmptyStateBox("أضف قنواتك المفضلة بالضغط على رمز النجمة")
                    } else {
                        ChannelGrid(
                            channels = favoriteChannels,
                            isLargeScreen = isLargeScreen,
                            favoriteIds = favoriteIds,
                            onOpenChannel = onOpenChannel,
                            onToggleFavorite = onToggleFavorite,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }

                MemiTab.TV, MemiTab.RADIO -> {
                    val listTopics = if (activeTab == MemiTab.TV) tvTopics else radioTopics
                    LazyRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        contentPadding = PaddingValues(vertical = 4.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(bottom = 12.dp)
                    ) {
                        items(listTopics, key = { it.id }) { topic ->
                            TopicChip(
                                topic = topic,
                                selected = topic.id == selectedTopicId,
                                onClick = { onSelectTopic(topic) }
                            )
                        }
                    }

                    if (isLoading && topicChannels.isEmpty()) {
                        CenteredLoader()
                    } else if (topicChannels.isEmpty()) {
                        EmptyStateBox("لا توجد قنوات متاحة في هذه الباقة")
                    } else {
                        ChannelGrid(
                            channels = topicChannels,
                            isLargeScreen = isLargeScreen,
                            favoriteIds = favoriteIds,
                            onOpenChannel = onOpenChannel,
                            onToggleFavorite = onToggleFavorite,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }
        }
    }

    if (isLargeScreen) {
        Row(
            modifier = Modifier
                .fillMaxSize()
                .background(MemiBackground)
        ) {
            NavigationRail(containerColor = MemiSurface) {
                Spacer(Modifier.height(16.dp))
                MemiTab.entries.forEach { tab ->
                    NavigationRailItem(
                        selected = activeTab == tab,
                        onClick = { onSelectTab(tab) },
                        icon = { TabIcon(tab) },
                        label = { Text(tab.label, fontSize = 11.sp) }
                    )
                }
            }
            bodyContent(Modifier.weight(1f))
        }
    } else {
        Scaffold(
            containerColor = MemiBackground,
            bottomBar = {
                NavigationBar(containerColor = MemiSurface) {
                    PRIMARY_TABS.forEach { tab ->
                        NavigationBarItem(
                            selected = activeTab == tab,
                            onClick = { onSelectTab(tab) },
                            icon = { TabIcon(tab) },
                            label = { Text(tab.label, fontSize = 10.sp) }
                        )
                    }
                }
            }
        ) { paddingValues ->
            bodyContent(Modifier.padding(paddingValues))
        }
    }
}

@Composable
private fun ChannelGrid(
    channels: List<ChannelItem>,
    isLargeScreen: Boolean,
    favoriteIds: Set<String>,
    onOpenChannel: (ChannelItem) -> Unit,
    onToggleFavorite: (ChannelItem) -> Unit,
    modifier: Modifier = Modifier
) {
    LazyVerticalGrid(
        columns = GridCells.Adaptive(minSize = if (isLargeScreen) 185.dp else 148.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(bottom = 16.dp),
        modifier = modifier
    ) {
        items(channels, key = { it.id }) { channel ->
            ChannelTile(
                channel = channel,
                isFavorite = favoriteIds.contains(channel.id),
                onClick = { onOpenChannel(channel) },
                onToggleFavorite = { onToggleFavorite(channel) }
            )
        }
    }
}

@Composable
private fun EmptyStateBox(message: String) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = MemiSurface,
        border = BorderStroke(1.dp, MemiBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 40.dp, horizontal = 16.dp),
            contentAlignment = Alignment.Center
        ) {
            Text(text = message, color = MemiTextSecondary, fontSize = 13.sp)
        }
    }
}

@Composable
private fun TabIcon(tab: MemiTab) {
    val icon = when (tab) {
        MemiTab.HOME -> Icons.Rounded.Home
        MemiTab.BEIN -> Icons.Rounded.SportsSoccer
        MemiTab.TV -> Icons.Rounded.LiveTv
        MemiTab.RADIO -> Icons.Rounded.Radio
        MemiTab.FAVORITES -> Icons.Rounded.Star
        MemiTab.API -> Icons.Rounded.Settings
    }
    Icon(imageVector = icon, contentDescription = tab.label)
}

@Composable
private fun CenteredLoader() {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(220.dp),
        contentAlignment = Alignment.Center
    ) {
        CircularProgressIndicator(color = MemiPrimary)
    }
}

@Composable
private fun TopicChip(topic: TopicItem, selected: Boolean, onClick: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    Surface(
        shape = RoundedCornerShape(8.dp),
        color = if (selected) MemiPrimary else MemiSurface,
        border = BorderStroke(
            width = if (focused) 2.dp else 1.dp,
            color = if (focused) Color.White else if (selected) MemiPrimary else MemiBorder
        ),
        modifier = Modifier
            .onFocusChanged { focused = it.isFocused }
            .focusable()
            .clickable(onClick = onClick)
    ) {
        Text(
            text = if (topic.id == "bein_sport") "beIN Sports" else topic.name,
            color = if (selected) Color.White else MemiTextPrimary,
            fontSize = 12.sp,
            fontWeight = FontWeight.Medium,
            maxLines = 1,
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 9.dp)
        )
    }
}

@Composable
private fun ChannelTile(
    channel: ChannelItem,
    isFavorite: Boolean,
    onClick: () -> Unit,
    onToggleFavorite: () -> Unit
) {
    var focused by remember { mutableStateOf(false) }
    Surface(
        shape = RoundedCornerShape(10.dp),
        color = MemiSurface,
        border = BorderStroke(
            width = if (focused) 2.dp else 1.dp,
            color = if (focused) MemiPrimary else MemiBorder
        ),
        modifier = Modifier
            .fillMaxWidth()
            .onFocusChanged { focused = it.isFocused }
            .focusable()
            .clickable(onClick = onClick)
    ) {
        Column(modifier = Modifier.padding(10.dp)) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(16f / 9f)
                    .clip(RoundedCornerShape(8.dp))
                    .background(MemiSurfaceVariant),
                contentAlignment = Alignment.Center
            ) {
                if (channel.logoUrl.isNotBlank()) {
                    AsyncImage(
                        model = channel.logoUrl,
                        contentDescription = channel.name,
                        contentScale = ContentScale.Fit,
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(10.dp)
                    )
                } else {
                    Text(
                        text = channel.name.take(3).uppercase(),
                        color = MemiTextSecondary,
                        fontWeight = FontWeight.Bold
                    )
                }

                IconButton(
                    onClick = onToggleFavorite,
                    modifier = Modifier
                        .align(Alignment.TopStart)
                        .size(30.dp)
                ) {
                    Icon(
                        imageVector = if (isFavorite) Icons.Rounded.Star else Icons.Rounded.StarBorder,
                        contentDescription = "المفضلة",
                        tint = if (isFavorite) Color(0xFFFBBF24) else MemiTextSecondary,
                        modifier = Modifier.size(16.dp)
                    )
                }
            }
            Spacer(Modifier.height(8.dp))
            Text(
                text = channel.name,
                color = MemiTextPrimary,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                text = if (channel.type == "radio") "إذاعة مباشرة" else "بث مباشر",
                color = MemiSuccess,
                fontSize = 11.sp
            )
        }
    }
}

@Composable
private fun ApiConfigView(
    initialBaseUrl: String,
    initialApiKey: String,
    onSave: (String, String) -> Unit
) {
    var baseUrl by remember(initialBaseUrl) { mutableStateOf(initialBaseUrl) }
    var apiKey by remember(initialApiKey) { mutableStateOf(initialApiKey) }

    Surface(
        shape = RoundedCornerShape(12.dp),
        color = MemiSurface,
        border = BorderStroke(1.dp, MemiBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(
                text = "إعدادات الربط مع الخادم (X-API-Key)",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = MemiTextPrimary
            )
            Text(
                text = "انسخ رابط الخادم وكود X-API-Key الدائم من لوحة التحكم /meme.",
                fontSize = 12.sp,
                color = MemiTextSecondary
            )
            OutlinedTextField(
                value = baseUrl,
                onValueChange = { baseUrl = it },
                label = { Text("رابط الخادم (APP_URL)") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = apiKey,
                onValueChange = { apiKey = it },
                label = { Text("مفتاح X-API-Key") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Button(
                onClick = { onSave(baseUrl.trim(), apiKey.trim()) },
                colors = ButtonDefaults.buttonColors(containerColor = MemiPrimary),
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("حفظ والاتصال الآن", color = Color.White, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}
