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
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.LiveTv
import androidx.compose.material.icons.rounded.Radio
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.SportsSoccer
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
    API("الربط")
}

@Composable
fun HomeScreen(
    siteName: String,
    activeTab: MemiTab,
    onSelectTab: (MemiTab) -> Unit,
    tvTopics: List<TopicItem>,
    radioTopics: List<TopicItem>,
    beinChannels: List<ChannelItem>,
    topicChannels: List<ChannelItem>,
    selectedTopicId: String,
    onSelectTopic: (TopicItem) -> Unit,
    beinRepair: BeinRepairStatus,
    isLoading: Boolean,
    errorText: String?,
    currentBaseUrl: String,
    currentApiKey: String,
    onSaveConnection: (String, String) -> Unit,
    onRefresh: () -> Unit,
    onOpenChannel: (ChannelItem) -> Unit
) {
    val screenWidthDp = LocalConfiguration.current.screenWidthDp
    val isLargeScreen = screenWidthDp >= 720 // Tablets & Android TV

    val bodyContent: @Composable (Modifier) -> Unit = { mod ->
        Column(
            modifier = mod
                .fillMaxSize()
                .background(MemiBackground)
                .padding(horizontal = 16.dp, vertical = 12.dp)
        ) {
            // Flat Top App Bar
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column {
                    Text(
                        text = siteName,
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold,
                        color = MemiTextPrimary
                    )
                    if (beinRepair.readyChannels > 0) {
                        Text(
                            text = "beIN جاهز: ${beinRepair.readyChannels}/${beinRepair.totalChannels} · ${beinRepair.avgFastestLatencyMs}ms",
                            fontSize = 11.sp,
                            color = MemiSuccess
                        )
                    }
                }
                IconButton(onClick = onRefresh) {
                    Icon(
                        imageVector = Icons.Rounded.Refresh,
                        contentDescription = "تحديث",
                        tint = MemiTextPrimary
                    )
                }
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

            when (activeTab) {
                MemiTab.API -> ApiConfigView(
                    initialBaseUrl = currentBaseUrl,
                    initialApiKey = currentApiKey,
                    onSave = onSaveConnection
                )

                MemiTab.HOME -> {
                    Text(
                        text = "باقة beIN Sports المباشرة",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = MemiTextPrimary,
                        modifier = Modifier.padding(bottom = 8.dp)
                    )
                    if (isLoading && beinChannels.isEmpty()) {
                        CenteredLoader()
                    } else {
                        LazyVerticalGrid(
                            columns = GridCells.Adaptive(minSize = if (isLargeScreen) 185.dp else 148.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            contentPadding = PaddingValues(bottom = 16.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            items(beinChannels, key = { it.id }) { channel ->
                                ChannelTile(channel = channel, onClick = { onOpenChannel(channel) })
                            }
                        }
                    }
                }

                MemiTab.BEIN -> {
                    Text(
                        text = "قنوات beIN Sports (أسرع سيرفر تلقائياً)",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = MemiTextPrimary,
                        modifier = Modifier.padding(bottom = 8.dp)
                    )
                    if (isLoading && beinChannels.isEmpty()) {
                        CenteredLoader()
                    } else {
                        LazyVerticalGrid(
                            columns = GridCells.Adaptive(minSize = if (isLargeScreen) 185.dp else 148.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            contentPadding = PaddingValues(bottom = 16.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            items(beinChannels, key = { it.id }) { channel ->
                                ChannelTile(channel = channel, onClick = { onOpenChannel(channel) })
                            }
                        }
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
                    } else {
                        LazyVerticalGrid(
                            columns = GridCells.Adaptive(minSize = if (isLargeScreen) 185.dp else 148.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            contentPadding = PaddingValues(bottom = 16.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            items(topicChannels, key = { it.id }) { channel ->
                                ChannelTile(channel = channel, onClick = { onOpenChannel(channel) })
                            }
                        }
                    }
                }
            }
        }
    }

    if (isLargeScreen) {
        // Android TV & Tablet Layout: Material 3 Navigation Rail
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
        // Phone Layout: Material 3 Bottom Navigation Bar
        Scaffold(
            containerColor = MemiBackground,
            bottomBar = {
                NavigationBar(containerColor = MemiSurface) {
                    MemiTab.entries.forEach { tab ->
                        NavigationBarItem(
                            selected = activeTab == tab,
                            onClick = { onSelectTab(tab) },
                            icon = { TabIcon(tab) },
                            label = { Text(tab.label, fontSize = 11.sp) }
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
private fun TabIcon(tab: MemiTab) {
    val icon = when (tab) {
        MemiTab.HOME -> Icons.Rounded.Home
        MemiTab.BEIN -> Icons.Rounded.SportsSoccer
        MemiTab.TV -> Icons.Rounded.LiveTv
        MemiTab.RADIO -> Icons.Rounded.Radio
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
            text = topic.name,
            color = if (selected) Color.White else MemiTextPrimary,
            fontSize = 12.sp,
            fontWeight = FontWeight.Medium,
            maxLines = 1,
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 9.dp)
        )
    }
}

@Composable
private fun ChannelTile(channel: ChannelItem, onClick: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    Surface(
        shape = RoundedCornerShape(10.dp),
        color = MemiSurface,
        border = BorderStroke(
            width = if (focused) 2.5.dp else 1.dp,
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
            val bestLatency = channel.sources.firstOrNull()?.latencyMs ?: 0
            Text(
                text = if (bestLatency > 0) "مباشر · ${bestLatency}ms" else "تشغيل فوري",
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
